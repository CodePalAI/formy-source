/**
 * @fileoverview /features/prefilled-links: a form that opens with answers
 * already in it ("טופס ממולא מראש"), from a link, a list or an API call; a
 * value the respondent sees but cannot change; a value they never see; and a
 * client's personal link prepared by the form assistant.
 *
 * Capability manifest ids `url-prefill`, `field-id`, `read-only-prefill`,
 * `per-recipient-values`, `ai-prefill-link` and `signing-request-api`
 * (client/data/capabilities.js); /features directory rows `hidden-fields-and-ids`,
 * `bulk-send` and `remember-on-device` (data/seo/capability-directory.js);
 * `submission-attribution` (data/seo/page-provenance.js CODE_CAPABILITIES).
 *
 * Plan gates (api/config/plans.php, the live plan matrix on 2026-10-16):
 * prefill, the ״מושבת״ and ״מוסתר״ field states and the signing API have none;
 * bulk send (`bulk_send`) and generated ids (`generated_ids`) are Lite and
 * above, and bulk send is withheld from the trial
 * (PlanPolicy::TRIAL_WITHHELD_FEATURES); the assistant's links spend the
 * plan's monthly AI requests (`ai_generations_per_month`).
 *
 * Every number, plan, limit and interface label the page states lives in this
 * file, and test/unit/prefilled-links-page.test.ts pins each one to what it
 * describes: the link format to the serialiser the share tab and the
 * assistant use, the limits to the code that enforces them, every quoted
 * label to client/i18n/lang/he.json or the component that renders it.
 *
 * Brief and claims ledger: docs/seo/briefs/features/prefilled-links.md.
 * Author: Tomer Gal (CTO). Approval: approved by Tomer Gal (CTO) — standing
 * approval, 2026-10-16.
 */

import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix.js'

export const PREFILLED_LINKS_PATH = '/features/prefilled-links'

/**
 * The capabilities whose state the page's claims depend on (page provenance):
 * manifest ids, /features directory rows and the code capability for campaign
 * attribution.
 */
export const PREFILLED_LINKS_CAPABILITIES = Object.freeze([
  'url-prefill',
  'field-id',
  'read-only-prefill',
  'hidden-fields-and-ids',
  'per-recipient-values',
  'ai-prefill-link',
  'bulk-send',
  'signing-request-api',
  'remember-on-device',
  'submission-attribution',
  'tracking-consent',
  'custom-domain',
])

/**
 * First published (the day the page went live), and the day every fact below was last
 * checked against production. The page's dateModified is the later of the two, so it
 * never precedes publication.
 */
export const PREFILLED_LINKS_PUBLISHED_AT = '2026-10-17'
export const PREFILLED_LINKS_VERIFIED_AT = '2026-10-16'
export const PREFILLED_LINKS_VERIFIED_LABEL = '16 באוקטובר 2026'
export const PREFILLED_LINKS_MODIFIED_AT = PREFILLED_LINKS_VERIFIED_AT > PREFILLED_LINKS_PUBLISHED_AT ? PREFILLED_LINKS_VERIFIED_AT : PREFILLED_LINKS_PUBLISHED_AT

/** The deployed version the facts were read from (`/api/content/feature-flags` `version`). */
export const PRODUCTION_VERSION_CHECKED = 'ab912652a'

/** Plan features the page names, as api/config/plans.php keys them. */
export const PLAN_FEATURES = Object.freeze({
  bulkSend: 'bulk_send',
  generatedIds: 'generated_ids',
  // An email notification to an address other than the owner's own.
  emailRecipients: 'email_advanced_recipients',
  // Slack, Discord and Telegram notifications.
  proIntegrations: 'pro_integrations',
})

/** The limits the page states, each pinned by the test to the code that enforces it. */
export const LIMITS = Object.freeze({
  aiLinksPerMessage: 5, // FormChatOperationSchemas::MAX_PREFILL_LINKS
  aiLinkMaxLength: 6000, // FormChatPrefillLinks::MAX_URL_LENGTH
  bulkRecipients: 5000, // BulkSendController: 'recipients' => max:5000
  bulkPrefillFields: 100, // BulkSendController: 'recipients.*.prefill' => max:100
  invitationsPerHour: 200, // config/signing.php max_invitations_per_workspace_per_hour
  rememberDays: 90, // lib/forms/remembered-fields.js REMEMBERED_FIELD_DAYS
  rememberChars: 255, // lib/forms/remembered-fields.js REMEMBERED_FIELD_MAX_LENGTH
  attributionParameters: 16, // SubmissionAttribution::PARAMETERS
  trialDays: 14, // config/formy.php plan_trial.days
})

/**
 * Interface labels the page quotes, keyed by their i18n path. The page writes
 * them through this map so a label is spelled one way, and the test compares
 * each with he.json.
 */
export const UI_LABELS = Object.freeze({
  'forms.show.nav.share': 'שיתוף',
  'forms.show.nav.integrations': 'אינטגרציות',
  'forms.share.url_prefill.cta': 'מילוי מראש ב-URL',
  'forms.share.url_prefill.title': 'מילוי מראש לטופס דרך ה-URL',
  'forms.share.url_prefill.generate': 'יצירת URL עם מילוי מראש',
  'forms.share.url_prefill.result_title': 'כתובת מילוי מראש',
  'forms.share.home_screen.title': 'גישה מהירה מהטלפון',
  'forms.share.home_screen.personal_cta': 'יצירת קישור אישי',
  'forms.automation.title': 'אוטומציה ו-API',
  'forms.automation.column_id': 'מזהה השדה',
  'forms.automation.prefill_title': 'קישור עם ערכים ממולאים',
  'forms.automation.api_title': 'שליחת מסמך ממולא לחתימה',
  'forms.automation.token_link': 'יצירת טוקן API',
  'editor.field_panel.field_identifier_integrations': 'מזהה שדה ואינטגרציות',
  'editor.field_panel.copy_field_id': 'העתקת מזהה שדה',
  'editor.field_options.group_general': 'כללי',
  'editor.field_options.group_advanced': 'מתקדם',
  'editor.field_state.label': 'מצב השדה',
  'editor.field_state.disabled': 'מושבת',
  'editor.field_state.hidden': 'מוסתר',
  'editor.field_state.required': 'חובה',
  'editor.field_state.disabled_tooltip': 'השדה מוצג אך נעול לעריכה — שימושי להצגת ערך שמולא מראש.',
  'editor.field_options.prefill': 'ערך ממולא מראש',
  'editor.field_options.prefill_today': 'מילוי מראש בתאריך של היום',
  'editor.field_options.generates_auto_increment_id': 'מספר רץ אוטומטי',
  'editor.field_options.generates_uuid': 'מזהה ייחודי אוטומטי',
  'editor.field_options.remember_on_device': 'לאפשר למשיב לזכור את הערך במכשיר שלו',
  'forms.remembered_field.save': 'זכירת הערך במכשיר הזה',
  'editor.ai_chat.button': 'עוזר AI',
  'editor.ai_chat.prefill_links.copy': 'העתקת הקישור',
  'editor.ai_chat.prefill_links.open': 'פתיחה',
  'editor.ai_chat.prefill_links.locked': 'נעול',
  'editor.ai_chat.prefill_links.send_yourself': 'הקישור לא נשלח לאף אחד. העתיקו אותו ושלחו בעצמכם.',
  'bulk_send.title': 'שליחה מרוכזת',
  'bulk_send.mode.fill': 'שליחה למילוי',
  'bulk_send.mode.sign': 'שליחה לחתימה',
  'bulk_send.step_recipients.tab_import': 'הדבקה או קובץ',
  'bulk_send.import.download_template': 'הורדת קובץ לדוגמה',
  'bulk_send.resume': 'המשך שליחה',
  'integrations.email.fields.include_hidden_fields_label': 'כלול שדות מוסתרים',
  'editor.form_settings.pdf.include_hidden_fields': 'צירוף שדות מוסתרים',
  'integrations.logic.title': 'מתי האינטגרציה תרוץ?',
  'editor.form_settings.privacy.preset_protected_title': 'שאלון מוגן',
  'editor.form_settings.submission.editable_submissions': 'תגובות ניתנות לעריכה',
})

/**
 * Labels written into a component rather than the locale file. The test
 * checks that each file still renders the label.
 */
export const COMPONENT_LABELS = Object.freeze({
  'העתקת כתובת': 'client/components/open/forms/components/FormUrlPrefill.vue',
  'שיתוף הטופס': 'client/pages/forms/[slug]/show/share.vue',
  'עוד אפשרויות': 'client/pages/forms/[slug]/show/share.vue',
  'קישורים אישיים ומילוי מראש': 'client/pages/forms/[slug]/show/share.vue',
  'הגדרות מתקדמות': 'client/components/pages/forms/show/AdvancedFormUrlSettingsPopover.vue',
  'שליחה אוטומטית': 'client/components/pages/forms/show/AdvancedFormUrlSettingsPopover.vue',
  'חידוש הקישור': 'client/components/pages/forms/show/RegenerateFormLink.vue',
  'טפסים - כתיבה': 'client/composables/query/useTokens.js',
})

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

/** The lowest plan with bulk send, and with generated ids (both Lite today). */
export const BULK_SEND_TIER = lowestTierWith(PLAN_FEATURES.bulkSend)
export const GENERATED_IDS_TIER = lowestTierWith(PLAN_FEATURES.generatedIds)
const bulkPlan = TIER_NAMES[BULK_SEND_TIER]
const idsPlan = TIER_NAMES[GENERATED_IDS_TIER]
const freeAiRequests = FALLBACK_PLAN_MATRIX.tiers.free.limits.ai_generations_per_month

const aiQuotaText = (tier) => {
  const quota = FALLBACK_PLAN_MATRIX.tiers[tier].limits.ai_generations_per_month
  return quota === null || quota === undefined ? 'ללא מכסה חודשית' : number(quota)
}

/** One row per plan, read from the plan matrix the pricing page renders. */
export const PLAN_ROWS = Object.freeze(tiers.map((tier) => ({
  tier,
  name: TIER_NAMES[tier],
  prefill: 'כלול',
  generatedIds: feature(tier, PLAN_FEATURES.generatedIds) ? 'כלול' : 'לא כלול',
  bulkSend: feature(tier, PLAN_FEATURES.bulkSend) ? 'כלול' : 'לא כלול',
  ai: aiQuotaText(tier),
})))

export const PAGE = Object.freeze({
  title: 'טופס ממולא מראש: קישור אישי עם הפרטים של כל לקוח',
  description: 'ב-Formy מוסיפים לקישור של טופס את מזהה השדה והערך, והטופס נפתח כשהפרטים כבר בפנים. אפשר לנעול ערך, להסתיר שדה ולתת לכל לקוח ערכים משלו, בכל המסלולים.',
  eyebrow: 'יכולות Formy · שיתוף ושליחה',
  heading: 'טופס ממולא מראש: קישור אישי שנפתח עם הפרטים של הלקוח',
  breadcrumb: 'קישור עם מילוי מראש',
  answer: `קישור עם מילוי מראש הוא כתובת של טופס שבסופה מזהי שדות וערכים. מי שפותח אותו רואה את הטופס כשחלק מהתשובות כבר כתובות, וממלא רק את מה שחסר. ב-Formy יוצרים קישור כזה בלשונית ${L('forms.show.nav.share')} בכפתור ${L('forms.share.url_prefill.cta')}, או מבקשים מ${L('editor.ai_chat.button')} שבעורך להכין קישור אישי ללקוח בשמו. שדה במצב ${L('editor.field_state.disabled')} מציג את הערך בלי לאפשר לשנות אותו בטופס.`,
  statement: `נכון ל-${PREFILLED_LINKS_VERIFIED_LABEL}, Formy (פורמי) ממלאת שדות מהקישור בכל המסלולים, כולל Free: טקסט, מספר, אימייל, טלפון, בחירה, תיבת סימון, תאריך ודירוג. גם מצבי השדה ${L('editor.field_state.disabled')} ו${L('editor.field_state.hidden')} זמינים בכל המסלולים. ערכים אישיים לכל נמען מקובץ CSV עוברים ב${L('bulk_send.title')}, ממסלול ${bulkPlan} (לא בתקופת הניסיון), עד ${number(LIMITS.bulkRecipients)} נמענים במשלוח.`,
})

/** The short facts beside the opening answer. */
export const QUICK_FACTS = Object.freeze([
  { term: 'איפה יוצרים', detail: `בלשונית ${L('forms.show.nav.share')} של הטופס, בכפתור ${L('forms.share.url_prefill.cta')}` },
  { term: 'מבנה הקישור', detail: 'סימן שאלה אחרי כתובת הטופס, ואחריו מזהה השדה, סימן שווה והערך. כמה שדות מחברים בסימן &' },
  { term: 'ערך שאסור לשנות', detail: `מצב השדה ${L('editor.field_state.disabled')}: הערך מוצג ונשמר, והממלא לא יכול לשנות אותו בטופס` },
  { term: 'ערך שלא מוצג', detail: `מצב השדה ${L('editor.field_state.hidden')}: הערך נשמר עם התגובה, והממלא לא רואה את השדה` },
  { term: 'קישור אישי מהצ׳אט', detail: `${L('editor.ai_chat.button')} מכין עד ${LIMITS.aiLinksPerMessage} קישורים בהודעה אחת, והם נספרים כבקשת AI אחת` },
  { term: 'רשימה שלמה', detail: `${L('bulk_send.title')} מקובץ CSV, עד ${number(LIMITS.bulkRecipients)} נמענים, מ-${bulkPlan}` },
  { term: 'מסלול', detail: 'מילוי מראש, נעילה והסתרה בכל המסלולים, כולל Free' },
])

export const SECTION_NAV = Object.freeze([
  { id: 'what', label: 'מה זה' },
  { id: 'howto', label: 'איך יוצרים קישור' },
  { id: 'format', label: 'מבנה הקישור' },
  { id: 'lock', label: 'ערך נעול' },
  { id: 'hidden', label: 'שדה מוסתר' },
  { id: 'per-client', label: 'קישור לכל לקוח' },
  { id: 'team', label: 'לכל איש צוות' },
  { id: 'uses', label: 'דוגמאות ותבניות' },
  { id: 'privacy', label: 'פרטיות' },
  { id: 'limits', label: 'מגבלות ומסלולים' },
  { id: 'not', label: 'מה זה לא עושה' },
  { id: 'compare', label: 'בכלים אחרים' },
  { id: 'faq', label: 'שאלות נפוצות' },
])

export const WHAT_PARAGRAPHS = Object.freeze([
  'לכל טופס ב-Formy יש כתובת אחת, שמתחילה ב-formy.co.il/forms/. מוסיפים לסוף הכתובת סימן שאלה, את המזהה של שדה, סימן שווה ואת הערך, והטופס נפתח כשהערך כבר כתוב בשדה. כך שולחים ללקוח טופס שהשם, החבילה והמחיר שלו כבר בו, והוא רק בודק, משלים את מה שחסר וחותם אם צריך.',
  `שדה שלא מופיע בקישור נשאר כמו שהגדרתם אותו בטופס. מי שפותח את הקישור יכול לשנות כל ערך שמולא מראש, אלא אם מצב השדה הוא ${L('editor.field_state.disabled')}. שדה במצב ${L('editor.field_state.hidden')} מקבל את הערך מהקישור ושומר אותו בתגובה, והממלא לא רואה אותו.`,
  'מזהה שלא שייך לאף שדה בטופס לא משנה כלום, ו-Formy לא שומרת אותו בתגובה. ערך בשדה בחירה שלא תואם אף אפשרות נשאר בשדה, והטופס לא יישלח עד שהממלא יתקן אותו. כך טעות במיפוי מתגלה מול הממלא, ולא אחרי שחוזה חזר חתום בלי שם החבילה.',
])

/**
 * The worked example under "what": one client's link, field by field. The ids
 * and the slug are invented. The test builds `url` from `base` and the fields
 * with URLSearchParams, the serialiser the share tab uses, and compares.
 */
export const EXAMPLE_LINK = Object.freeze({
  caption: 'דוגמה: הקישור האישי של לקוחה בשם דנה כהן',
  base: 'https://formy.co.il/forms/client-onboarding',
  fields: Object.freeze([
    { name: 'שם הלקוח', id: '3f6c2a1e-8b4d-4c2f-9a71-1d2e3f4a5b6c', value: 'דנה כהן', state: 'רגיל', sees: 'ממולא, ואפשר לתקן' },
    { name: 'חבילה', id: '8a1d4e2b-5c3f-4a6e-b7d8-9e0f1a2b3c4d', value: 'חבילה 2', state: UI_LABELS['editor.field_state.disabled'], sees: 'ממולא ונעול' },
    { name: 'מחיר חודשי', id: 'c4b3a2d1-6e5f-4d7c-8b9a-0f1e2d3c4b5a', value: '13000', state: UI_LABELS['editor.field_state.disabled'], sees: 'ממולא ונעול' },
    { name: 'מספר לקוח', id: '5e6f7a8b-9c0d-4e1f-a2b3-c4d5e6f7a8b9', value: 'C-1042', state: UI_LABELS['editor.field_state.hidden'], sees: 'לא מוצג, ונשמר בתגובה' },
  ].map((field) => Object.freeze(field))),
  url: 'https://formy.co.il/forms/client-onboarding?3f6c2a1e-8b4d-4c2f-9a71-1d2e3f4a5b6c=%D7%93%D7%A0%D7%94+%D7%9B%D7%94%D7%9F&8a1d4e2b-5c3f-4a6e-b7d8-9e0f1a2b3c4d=%D7%97%D7%91%D7%99%D7%9C%D7%94+2&c4b3a2d1-6e5f-4d7c-8b9a-0f1e2d3c4b5a=13000&5e6f7a8b-9c0d-4e1f-a2b3-c4d5e6f7a8b9=C-1042',
  note: 'העברית והרווחים מקודדים בקישור, ולכן ״דנה כהן״ נכתב ‎%D7%93%D7%A0%D7%94+%D7%9B%D7%94%D7%9F‎. דפדפנים מציגים אותו בדרך כלל בעברית בשורת הכתובת.',
})

/**
 * Real screenshots of the product, captured on 2026-10-16 from a local run of
 * Formy (the seo-geo-integration trunk build, Chromium in Hebrew, 2x) with
 * invented demo data: a form ״אישור חבילה ופרטי לקוח״ whose ״חבילה״ and
 * ״מחיר חודשי (₪)״ are ״מושבת״ and whose ״מספר לקוח״ is ״מוסתר״. Metadata is
 * stripped. /img/** is cached as immutable, so new bytes need new file names.
 * The share-tab window is the page's hero and its primaryImageOfPage.
 */
export const SCREENSHOTS_CAPTURED_AT = '2026-10-16'
export const DEMO_FORM = Object.freeze({ title: 'אישור חבילה ופרטי לקוח', locked: ['חבילה', 'מחיר חודשי (₪)'], hidden: 'מספר לקוח' })

const SCREENSHOT_NOTE = 'צילום מסך מהמוצר בהרצה מקומית, עם נתונים בדויים.'

export const SCREENSHOTS = Object.freeze({
  share: Object.freeze({
    webp: '/img/product/prefilled-links-share-he.webp',
    jpg: '/img/product/prefilled-links-share-he.jpg',
    width: 840,
    height: 1045,
    alt: `החלון ${L('forms.share.url_prefill.title')} בלשונית השיתוף של Formy: בשדה ״חבילה״ מסומנת ״חבילה 2״, בשדה ״מחיר חודשי (₪)״ כתוב 13000, הטלפון ו״תאריך התחלה מבוקש״ ריקים, ובשדה ״מספר לקוח (שדה מוסתר)״ כתוב C-1042. מתחת הכפתור ${L('forms.share.url_prefill.generate')}, ובחלק ${L('forms.share.url_prefill.result_title')} הקישור שנוצר והכפתור ${C('העתקת כתובת')}.`,
    caption: `החלון שבו יוצרים קישור ממולא: ממלאים רק את מה שצריך להגיע מלא, גם שדה מוסתר ושדה מושבת, ומעתיקים את הכתובת. ${SCREENSHOT_NOTE}`,
  }),
  phone: Object.freeze({
    webp: '/img/product/prefilled-links-phone-he.webp',
    jpg: '/img/product/prefilled-links-phone-he.jpg',
    width: 640,
    height: 999,
    alt: 'הטופס כפי שנפתח בטלפון מהקישור הממולא: בשדה הראשון כתוב ״דנה כהן״ ואפשר לערוך אותו, ב״חבילה״ מסומנת ״חבילה 2״ והאפשרויות אפורות ונעולות, ב״מחיר חודשי (₪)״ כתוב 13000 בשדה אפור ונעול, ״טלפון״ ו״תאריך התחלה מבוקש״ ריקים, ובסוף הכפתור ״שליחה״.',
    caption: `כך הלקוחה רואה את הקישור: השם כבר כתוב ואפשר לתקן אותו, החבילה והמחיר נעולים, ואת השאר היא ממלאת. ${SCREENSHOT_NOTE}`,
  }),
  editor: Object.freeze({
    webp: '/img/product/prefilled-links-editor-he.webp',
    jpg: '/img/product/prefilled-links-editor-he.jpg',
    width: 1600,
    height: 777,
    alt: 'עורך הטפסים של Formy עם הטופס ״אישור חבילה ופרטי לקוח״. ברשימת השדות ״מספר לקוח״ מסומן ״מוסתר״, ובתצוגה המקדימה השדות ״חבילה״ ו״מחיר חודשי (₪)״ אפורים ונעולים, והשדה המוסתר לא מוצג.',
    caption: `בעורך: שדה ״מושבת״ מופיע בתצוגה המקדימה אפור ונעול, ושדה ״מוסתר״ מסומן ברשימת השדות ולא מוצג בטופס. ${SCREENSHOT_NOTE}`,
  }),
})

export const SETUP_STEPS = Object.freeze([
  {
    name: 'פותחים את לשונית השיתוף',
    text: `בטופס שפורסם עוברים ללשונית ${L('forms.show.nav.share')}. בטופס שעדיין טיוטה מופיע שם קודם כרטיס לפרסום, וכלי השיתוף מופיעים רק אחרי הפרסום, כי קישור לטיוטה לא נפתח.`,
  },
  {
    name: `לוחצים על ${L('forms.share.url_prefill.cta')}`,
    text: `הכפתור נמצא מתחת לקישור של הטופס, בחלק ${C('עוד אפשרויות')}, אחרי שפותחים את ${C('קישורים אישיים ומילוי מראש')}. נפתח חלון בשם ${L('forms.share.url_prefill.title')}, ובתוכו הטופס עצמו.`,
  },
  {
    name: 'ממלאים רק את מה שצריך להופיע מראש',
    text: `כותבים ערכים רק בשדות שיגיעו מלאים, ומשאירים את השאר ריקים, גם שדות חובה. בחלון הזה אפשר למלא גם שדות במצב ${L('editor.field_state.hidden')} ו${L('editor.field_state.disabled')}.`,
  },
  {
    name: 'יוצרים את הכתובת',
    text: `לוחצים ${L('forms.share.url_prefill.generate')}. מתחת לטופס, ב${L('forms.share.url_prefill.result_title')}, מופיע הקישור עם המזהים והערכים.`,
  },
  {
    name: 'מעתיקים ושולחים',
    text: `לוחצים ${C('העתקת כתובת')} ושולחים את הקישור בכל ערוץ: מייל, וואטסאפ, SMS ממערכת שלכם או הודעה מה-CRM. לקישור של הלקוח הבא חוזרים לשלב 3 עם הערכים שלו.`,
  },
])

export const SETUP_NOTES = Object.freeze([
  `${C('שליחה אוטומטית')}, בכפתור ${C('הגדרות מתקדמות')} שליד הכותרת ${C('שיתוף הטופס')}, מצטרפת גם לקישור הממולא: פתיחה של הקישור שולחת את הטופס מיד. כך בונים תשובה בלחיצה אחת, למשל שני קישורים במייל, ״מגיע״ ו״לא מגיע״. כל פתיחה של קישור כזה בדפדפן שולחת תגובה, גם פתיחה בטעות.`,
  `${C('חידוש הקישור')} בלשונית ${L('forms.show.nav.share')} משנה את כתובת הטופס. כל קישור שכבר נשלח, ממולא או רגיל, יפסיק לפתוח את הטופס.`,
  `אחרי שליחה, כשהממלא בוחר למלא שוב באותו קישור, התגובה החדשה מתחילה מאותם ערכים שבקישור.`,
])

/** Where a field's id is, in the interface. */
export const FIELD_ID_PLACES = Object.freeze([
  {
    title: 'שדה אחד, בעורך',
    text: `בוחרים את השדה, ובהגדרות שלו, בקבוצה ${L('editor.field_panel.field_identifier_integrations')}, לוחצים ${L('editor.field_panel.copy_field_id')}.`,
  },
  {
    title: 'כל השדות, בלשונית האינטגרציות',
    text: `בלשונית ${L('forms.show.nav.integrations')} פותחים את ${L('forms.automation.title')}: כל שדה עם ${L('forms.automation.column_id')} שלו, ומתחת קישור לדוגמה, ${L('forms.automation.prefill_title')}, שבנוי מהשדות של הטופס הזה. בלוקים של עיצוב, כמו כותרת או פסקה, לא מופיעים שם, כי אין בהם מה למלא.`,
  },
])

export const FIELD_ID_NOTE = 'המזהה נקבע כשהשדה נוצר, ושינוי של שם השדה לא משנה אותו. בדרך כלל זו מחרוזת ארוכה של אותיות באנגלית, ספרות ומקפים.'

/**
 * How each kind of field reads a value from the link: the shapes the share
 * tab writes and the assistant reproduces (api/app/Service/Forms/PrefillLinkValue.php,
 * docs/features/prefill-and-field-ids.mdx). `types` are the stored property
 * types the row covers; `example` is the query string after the form address,
 * with ID standing for the field's id.
 */
export const FORMAT_ROWS = Object.freeze([
  { kinds: 'הזנת טקסט, אימייל, כתובת אינטרנט, מספר', types: ['text', 'email', 'url', 'number'], write: 'הערך עצמו. במספר בלי פסיק של אלפים', example: '?ID=13000' },
  { kinds: 'טלפון', types: ['phone_number'], write: 'קוד המדינה באנגלית, ואחריו המספר בפורמט בינלאומי. את הסימן + כותבים ‎%2B‎', example: '?ID=IL%2B972501234567' },
  { kinds: 'בחירה, כפתור בחירה', types: ['select'], write: 'הטקסט המדויק של האפשרות', example: '?ID=%D7%97%D7%91%D7%99%D7%9C%D7%94+2' },
  { kinds: 'בחירה מרובה', types: ['multi_select'], write: 'המזהה עם [] בסופו, פעם לכל אפשרות', example: '?ID[]=SEO&ID[]=PPC' },
  { kinds: 'תיבת סימון, מתג', types: ['checkbox'], write: 'true או false', example: '?ID=true' },
  { kinds: 'תאריך', types: ['date'], write: 'שנה-חודש-יום', example: '?ID=2026-11-01' },
  { kinds: 'תאריך עם שעה', types: ['date'], write: 'תאריך, שעה והפרש השעות מ-UTC, עם ‎%2B‎ במקום +', example: '?ID=2026-09-01T09:30:00%2B03:00' },
  { kinds: 'טווח תאריכים', types: ['date'], write: 'שני תאריכים, כל אחד עם [] אחרי המזהה', example: '?ID[]=2026-11-01&ID[]=2026-11-05' },
  { kinds: 'שעה בלבד', types: ['date'], write: 'שעות ודקות', example: '?ID=09:30' },
  { kinds: 'דירוג, סולם, מחוון', types: ['rating', 'scale', 'slider'], write: 'מספר בטווח של השדה ובקפיצות שלו', example: '?ID=4' },
])

/**
 * Field types the assistant will not put in a link (PrefillLinkValue::unsupported,
 * reason `link_unsupported_field`), as the editor names them.
 */
export const NOT_FROM_LINK = Object.freeze([
  { label: 'חתימה', type: 'signature' },
  { label: 'קובץ', type: 'files' },
  { label: 'רשימת פריטים', type: 'repeater' },
  { label: 'שדה מחושב', type: 'computed' },
  { label: 'מטריצה', type: 'matrix' },
])

export const FORMAT_NOTES = Object.freeze([
  `ערכים בעברית, רווחים וסימנים מקודדים בקישור. ${L('forms.share.url_prefill.cta')} והעוזר עושים את זה לבד. כשמערכת אחרת בונה את הקישור, כמו Make או גיליון, מעבירים כל ערך דרך פונקציה שמקודדת כתובות לפני שמחברים אותו לקישור.`,
  `אחרי כתובת הטופס בא סימן שאלה, ובין שדה לשדה בא הסימן &. קישור שכבר יש בו סימן שאלה, למשל עם ${C('שליחה אוטומטית')}, ממשיך ב-& ולא בסימן שאלה שני.`,
  `${L('editor.ai_chat.button')} לא ממלא בקישור ${NOT_FROM_LINK.map((field) => field.label).join(', ')}, ואומר למה. שדה מחושב Formy מחשבת בטופס ובשרת מתוך התשובות, וקישור לא משנה אותו.`,
])

export const LOCK_INTRO = `כדי שמחיר, חבילה או מספר לקוח יוצגו ללקוח בלי שיוכל לשנות אותם בטופס, משלבים שני דברים: ערך מהקישור, ומצב שדה ${L('editor.field_state.disabled')}. בממשק זה מתואר כך: ${L('editor.field_state.disabled_tooltip')} הערך מוצג, נשמר עם התגובה, ומופיע ב-PDF ובהתראות כמו כל תשובה.`

export const LOCK_STEPS = Object.freeze([
  `בעורך בוחרים את השדה, ובהגדרות שלו, בקבוצה ${L('editor.field_options.group_general')}, תחת ${L('editor.field_state.label')}, בוחרים ${L('editor.field_state.disabled')}.`,
  'שומרים את הטופס. הנעילה חלה מרגע השמירה.',
  `יוצרים את הקישור בלשונית ${L('forms.show.nav.share')} או מהעוזר. חלון ${L('forms.share.url_prefill.cta')} מאפשר למלא גם שדה מושבת.`,
])

export const LOCK_AI_NOTE = `אפשר גם לכתוב ל${L('editor.ai_chat.button')}, למשל, ״שהיא לא תוכל לשנות את החבילה והמחיר״. העוזר מגדיר את השדות האלה כ${L('editor.field_state.disabled')}, וזה שינוי בטופס שחל אחרי שמירה.`

export const LOCK_CAVEATS = Object.freeze([
  `הנעילה חלה על כל מי שפותח את הטופס. מי שיפתח אותו בלי קישור אישי יראה את השדה ריק ולא יוכל למלא אותו. כשבוחרים ${L('editor.field_state.disabled')} בעורך, ${L('editor.field_state.required')} מתבטל, כך שהטופס עדיין יישלח בלי השדה.`,
  'הנעילה היא בטופס, לא בקישור. מי שמקבל את הקישור יכול לשנות את הערך בכתובת לפני שהוא פותח אותה, והערך החדש יגיע נעול באותה מידה. Formy מקבלת בשדה כל ערך שהשדה עצמו מקבל.',
  `תנאים שאסור לשנות בשום מצב, כמו מחיר בהסכם, עדיף שלא יעברו בקישור בכלל. ב${L('bulk_send.mode.sign')} (מ-${bulkPlan}) או בקריאת API הם נשמרים עם המסמך, והנמען מקבל קישור אישי שבו הוא קורא וחותם, בלי לערוך את הערכים.`,
  `ערך שזהה לכל הלקוחות, כמו פרטי העסק בהצעת מחיר, לא צריך קישור: כותבים אותו ב${L('editor.field_options.prefill')}, בקבוצה ${L('editor.field_options.group_advanced')} של הגדרות השדה, ובוחרים ${L('editor.field_state.disabled')}. כך בנויה תבנית הצעת המחיר.`,
])

export const HIDDEN_PARAGRAPHS = Object.freeze([
  `שדה במצב ${L('editor.field_state.hidden')} לא מוצג למשיבים, אבל מקבל ערך מהקישור ושומר אותו בתגובה. כך מצרפים לכל תגובה מספר לקוח מה-CRM, שם סוכן, סניף או מקור פנייה, בלי לשאול עליהם.`,
  'הממלא לא רואה את השדה, אבל הערך כתוב בקישור שהוא קיבל, והוא יכול לראות אותו ולשנות אותו שם. לכן שדה מוסתר מתאים למידע שאין בעיה שהממלא יראה. הוא לא שומר סוד ולא מוכיח שהערך הגיע מכם.',
])

export const HIDDEN_FACTS = Object.freeze([
  {
    title: 'איפה הערך מופיע',
    text: `בטבלת התגובות ובייצוא. בהתראת אימייל רק אם מסמנים בה ${L('integrations.email.fields.include_hidden_fields_label')}, וב-PDF רק עם ${L('editor.form_settings.pdf.include_hidden_fields')} בהגדרות ה-PDF, כי אותו קובץ יכול להישלח גם לממלא.`,
  },
  {
    title: 'שדה מוסתר עם תנאי',
    text: 'שדה מוסתר בלי תנאי שומר תמיד את מה שהגיע בקישור. שדה מוסתר שתנאי של לוגיקה מציג רק לפעמים נשמר רק כשהתנאי התקיים.',
  },
  {
    title: 'ניתוב לפי הערך',
    text: `בהתראות ובחיבורים, ב${L('integrations.logic.title')}, אפשר לקבוע שהתראה תצא רק לפנייה מסניף מסוים, לפי הערך שהגיע בקישור. התראות במייל לכתובת שלכם וב-Webhook זמינות בכל המסלולים, התראה לכתובת שאינה שלכם זמינה מ-${TIER_NAMES[lowestTierWith(PLAN_FEATURES.emailRecipients)]}, והתראות ב-Slack, ב-Discord וב-Telegram מ-${TIER_NAMES[lowestTierWith(PLAN_FEATURES.proIntegrations)]}.`,
  },
  {
    title: 'מספר רץ או מזהה לכל תגובה',
    text: `ב${L('editor.field_options.group_advanced')} של שדה טקסט מפעילים ${L('editor.field_options.generates_auto_increment_id')} או ${L('editor.field_options.generates_uuid')}. השדה נשאר מוסתר, והערך נוצר בכל תגובה חדשה. זמין מ-${idsPlan}.`,
  },
])

export const ATTRIBUTION_NOTE = `פרמטרים של קמפיין, כמו utm_source, ‏utm_campaign, ‏gclid ו-fbclid, לא צריכים שדה מוסתר. Formy שומרת ${LIMITS.attributionParameters} פרמטרים כאלה עם כל תגובה, בנפרד מהתשובות, ומציגה אותם כעמודות בטבלת התגובות ובייצוא. בטופס עם רמת הפרטיות ${L('editor.form_settings.privacy.preset_protected_title')} הם לא נשמרים.`

export const PER_CLIENT_INTRO = 'כשלכל לקוח יש ערכים אחרים, כמו חבילה ומחיר, יש כמה דרכים להגיע לקישור או למסמך האישי שלו. ההבדל החשוב ביניהן הוא איפה עוברים הערכים: בכתובת עצמה, או שמורים אצל Formy עם המסמך.'

export const AI_LINK_PROMPT = 'תכין לי קישור לדנה כהן עם חבילה 2 ומחיר 13,000'

export const AI_LINK_POINTS = Object.freeze([
  `פותחים את ${L('editor.ai_chat.button')} בעורך הטופס וכותבים את הבקשה כמו שהייתם אומרים אותה. בתשובה מופיע כרטיס עם הקישור של הלקוחה, הערכים שהוא ממלא, והכפתורים ${L('editor.ai_chat.prefill_links.copy')} ו${L('editor.ai_chat.prefill_links.open')}.`,
  `העוזר לא שולח כלום. בכרטיס כתוב: ${L('editor.ai_chat.prefill_links.send_yourself')}`,
  `בהודעה אחת אפשר לבקש עד ${LIMITS.aiLinksPerMessage} קישורים, לכמה לקוחות, והיא נספרת כבקשת AI אחת מהמכסה החודשית. אם אף קישור לא הוכן, הבקשה לא נספרת.`,
  `Formy בונה את הקישור מהטופס השמור, באותו פורמט של ${L('forms.share.url_prefill.cta')}, ובודקת כל ערך מול השדה. ״2״ בשדה בחירה נקרא כ״חבילה 2״ רק אם זו האפשרות היחידה שמתאימה, ״13,000 ₪״ נכתב 13000, וטלפון ישראלי נכתב בפורמט של שדה הטלפון. ערך שלא מתאים לא נכנס, והתשובה אומרת למה.`,
  `כשמבקשים שהלקוח לא יוכל לשנות את הערכים, העוזר מגדיר את השדות האלה כ${L('editor.field_state.disabled')}, ובכרטיס הם מסומנים ${L('editor.ai_chat.prefill_links.locked')}.`,
  'הכרטיס מזהיר כשהטופס עדיין טיוטה, סגור או מוגן בסיסמה, כשערך הולך לשדה מוסתר, וכשבקישור יש מספר זהות או מידע אישי אחר. מספר של כרטיס אשראי לא נכנס לקישור בכלל.',
  `העוזר לא כותב ערכים של לקוח אחד ב${L('editor.field_options.prefill')} של השדה, שכל מי שפותח את הטופס רואה. שדה שנוסף או שונה ולא נשמר עדיין לא מקבל קישור: שומרים את הטופס ומבקשים שוב.`,
])

export const BULK_POINTS = Object.freeze([
  `ב${L('bulk_send.title')}, ממסלול ${bulkPlan}, בוחרים ${L('bulk_send.mode.fill')}, שבה כל נמען מקבל קישור אישי וממלא את הפרטים שלו, או ${L('bulk_send.mode.sign')}, שבה כל נמען מקבל מסמך מוכן וחותם עליו.`,
  `בלשונית ${L('bulk_send.step_recipients.tab_import')} לוחצים ${L('bulk_send.import.download_template')}: קובץ CSV עם העמודות email, ‏name ו-phone ועמודה לכל שדה בטופס, בשם של השדה. ממלאים שורה לכל נמען, וכל עמודה בשם של שדה ממלאת אותו בטופס של אותו נמען. גם מזהה שדה מתאים ככותרת.`,
  'לפני השליחה המסך מראה כמה עמודות ימולאו מראש, ומציין עמודות שלא זוהו כשדות. מספר עם פסיק, כמו 8,000, מפצל את השורה בקובץ CSV, ולכן מקיפים אותו במירכאות או כותבים 8000.',
  'הכותרות email, ‏name ו-phone, וגם אימייל, שם וטלפון, שמורות לפרטי הנמען. העמודה הראשונה מכל סוג היא של הנמען, ועמודה נוספת באותו שם ממלאת שדה בטופס, למשל שדה בשם ״שם״.',
  `עד ${number(LIMITS.bulkRecipients)} נמענים במשלוח, ועד ${LIMITS.bulkPrefillFields} שדות ממולאים לכל נמען. אחרי ${LIMITS.invitationsPerHour} הזמנות בשעה המשלוח נעצר, וממשיכים בכפתור ${L('bulk_send.resume')} בלי שאיש יקבל פעמיים.`,
  `ב${L('bulk_send.mode.fill')} הערכים עוברים בקישור האישי של כל נמען, כמו בכל קישור ממולא. ב${L('bulk_send.mode.sign')} הם נשמרים עם המסמך, והקישור שהנמען מקבל לא מכיל אותם.`,
])

export const API_POINTS = Object.freeze([
  `בטופס עם סבב חתימות, ${L('forms.automation.api_title')} ב-API שולחת מסמך אחד, כבר ממולא, לנמען אחד. הערכים עוברים בגוף הבקשה לפי מזהי השדות, ולא בקישור. הנמען מקבל הזמנה לחתום, רואה את הערכים ולא יכול לשנות אותם.`,
  `דוגמה לקריאה, עם המזהים של הטופס, נמצאת בלשונית ${L('forms.show.nav.integrations')} תחת ${L('forms.automation.title')}. צריך טוקן API עם ההרשאה ${C('טפסים - כתיבה')}, שיוצרים מ${L('forms.automation.token_link')}. כל מסמך כזה נספר במכסת המסמכים החתומים, כמו מסמך שנשלח מהמסך.`,
])

/**
 * The ways to give each client their own values, and where the values travel.
 * `plan` names the gate the way the pricing page does.
 */
export const ROUTE_ROWS = Object.freeze([
  {
    route: `${L('forms.share.url_prefill.cta')} בלשונית ${L('forms.show.nav.share')}`,
    who: 'אתם, קישור לכל לקוח',
    travel: 'בכתובת הקישור',
    change: `גלוי בקישור. שדה ${L('editor.field_state.disabled')} חוסם שינוי בטופס`,
    plan: 'כל המסלולים',
  },
  {
    route: `${L('editor.ai_chat.button')} בעורך`,
    who: `העוזר, עד ${LIMITS.aiLinksPerMessage} לקוחות בהודעה`,
    travel: 'בכתובת הקישור',
    change: `כמו קישור רגיל. העוזר יכול לנעול שדות לבקשתכם`,
    plan: `כל המסלולים, מתוך בקשות ה-AI החודשיות`,
  },
  {
    route: `${L('bulk_send.title')}: ${L('bulk_send.mode.fill')}`,
    who: 'עמודות בקובץ CSV, שורה לכל נמען',
    travel: 'בכתובת הקישור האישי',
    change: 'כמו קישור רגיל',
    plan: `${bulkPlan} ומעלה, לא בתקופת הניסיון`,
  },
  {
    route: `${L('bulk_send.title')}: ${L('bulk_send.mode.sign')}`,
    who: 'עמודות בקובץ CSV, שורה לכל נמען',
    travel: 'נשמרים עם המסמך. בקישור יש רק מפתח אישי',
    change: 'הנמען קורא וחותם, ולא עורך את הערכים',
    plan: `${bulkPlan} ומעלה, לא בתקופת הניסיון`,
  },
  {
    route: `${L('forms.automation.api_title')} (API)`,
    who: 'מערכת שלכם, קריאה לכל נמען',
    travel: 'בגוף הבקשה, ונשמרים עם המסמך',
    change: 'הנמען קורא וחותם, ולא עורך את הערכים',
    plan: 'כל המסלולים, במכסת המסמכים החתומים',
  },
])

export const TEAM_PARAGRAPHS = Object.freeze([
  `צוות שממלא את אותו טופס שוב ושוב, כמו טכנאים בשטח או גזבר שמוציא קבלות, לא צריך להקליד כל פעם את השם. בלשונית ${L('forms.show.nav.share')}, בחלק ${L('forms.share.home_screen.title')}, הכפתור ${L('forms.share.home_screen.personal_cta')} פותח את ${L('forms.share.url_prefill.cta')}. יוצרים לכל איש צוות קישור שהשם שלו כבר בו, ושומרים אותו כאייקון במסך הבית של הטלפון שלו.`,
  `דרך אחרת, בלי קישור לכל אחד: בהגדרות השדה, בקבוצה ${L('editor.field_options.group_advanced')}, מסמנים ${L('editor.field_options.remember_on_device')}. בטופס יופיע כפתור ${L('forms.remembered_field.save')}, והערך יחכה בשדה במילויים הבאים באותו דפדפן, עד ${LIMITS.rememberDays} יום ועד ${LIMITS.rememberChars} תווים. זה לא מזהה את מי שממלא, ולא מתאים למידע רגיש או למכשיר משותף.`,
])

/** Worked uses, each with how it is set up. */
export const USE_CASES = Object.freeze([
  {
    id: 'onboarding',
    title: 'טופס הצטרפות עם הפרטים שכבר יש לכם',
    who: 'משרד רואי חשבון שקולט לקוח חדש',
    what: 'הלקוח מקבל טופס שבו השם, מספר העוסק והשירות שסוכם כבר כתובים, ומשלים כתובת, מסמכים וחתימה.',
    how: `קישור מ${L('forms.share.url_prefill.cta')} או מהעוזר. השירות במצב ${L('editor.field_state.disabled')}.`,
  },
  {
    id: 'agreement',
    title: 'הסכם או הצעת מחיר שהמחיר בהם לא משתנה',
    who: 'סוכנות שסגרה עסקה בטלפון',
    what: 'הלקוח מקבל הסכם שהחבילה והמחיר כבר בו, קורא וחותם.',
    how: `${L('bulk_send.mode.sign')} (מ-${bulkPlan}) או קריאת API, כך שהערכים לא עוברים בקישור.`,
  },
  {
    id: 'crm',
    title: 'קישורים ממערכת דיוור או CRM',
    who: 'עסק ששולח ללקוחות בקשה לעדכון פרטים',
    what: 'מערכת שמכניסה לכל נמען את הפרטים שלו לקישור שולחת לכל אחד טופס שהשם והמייל שלו כבר בו, ומספר הלקוח בשדה מוסתר מזהה את התגובה.',
    how: 'כתובת הטופס, מזהי השדות ושדות המיזוג של המערכת, וכל ערך מקודד.',
  },
  {
    id: 'qr',
    title: 'קוד QR שפותח טופס ממולא',
    who: 'מארגן כנס עם כמה דוכנים',
    what: 'בכל דוכן תלוי קוד QR לטופס השארת פרטים, והקישור של כל דוכן ממלא את השדה המוסתר ״דוכן״.',
    how: `קישור מ${L('forms.share.url_prefill.cta')}, וממנו קוד בכל מחולל QR. קוד ה-QR שבלשונית ${L('forms.show.nav.share')} מוביל לקישור הרגיל, בלי ערכים.`,
  },
  {
    id: 'routing',
    title: 'פנייה שמגיעה לצוות הנכון',
    who: 'רשת עם כמה סניפים וטופס פניות אחד',
    what: 'לכל סניף קישור משלו שממלא את השדה המוסתר ״סניף״, וההתראה על כל פנייה מגיעה למנהל של אותו סניף.',
    how: `בהתראת אימייל לכל מנהל מגדירים ${L('integrations.logic.title')} לפי הסניף. התראה לכתובת שאינה שלכם זמינה מ-${TIER_NAMES[lowestTierWith(PLAN_FEATURES.emailRecipients)]}.`,
  },
])

/** Templates the page presents itself, before the list derived from template forms. */
export const TEMPLATE_LEAD_ITEMS = Object.freeze([
  {
    to: '/templates/building-committee-receipt-template',
    label: 'קבלה על תשלום ועד בית',
    description: `בשדה ״התקבל על ידי״ מסומן ${L('editor.field_options.remember_on_device')}: הגזבר שומר את השם שלו פעם אחת, והוא מחכה בקבלה הבאה.`,
  },
])

export const PRIVACY_INTRO = 'כל מה שכתוב בקישור גלוי לכל מי שרואה אותו. זה נכון לכל קישור ממולא, בכל מערכת טפסים, וגם ב-Formy.'

/** What happens to a prefilled link once it leaves you, as Formy behaves today. */
export const PRIVACY_FACTS = Object.freeze([
  'הקישור נשאר בשורת הכתובת ובהיסטוריית הדפדפן של מי שפתח אותו, ובכל צ׳אט או מייל שבו הוא עבר. Formy לא מוחקת את הערכים מהכתובת אחרי שהטופס נטען.',
  'מי שקיבל את הקישור יכול להעביר אותו הלאה, ומי שיפתח אותו יראה את אותם ערכים.',
  'חיברתם לטופס Google Analytics או Meta Pixel? אחרי שהממלא מסכים, הכלים האלה מקבלים את כתובת העמוד כמו בכל צפייה, יחד עם הערכים שבקישור. כך גם Google Tag Manager, אבל הוא נטען רק בטופס שמוצג בדומיין משלכם, וחיבור דומיין כבוי כרגע בשירות. Google אוסרת לשלוח ל-Google Analytics מידע שמזהה אדם, וכתובת עמוד היא אחת הדרכים הנפוצות שבהן זה קורה.',
  'מונה הצפיות של Formy שומר מקור תנועה, מכשיר ודפדפן, ולא את הערכים שבקישור.',
])

/** What Formy itself does about values in links. */
export const PRIVACY_SAFEGUARDS = Object.freeze([
  'עוזר ה-AI מזהיר כשקישור מכיל מספר זהות, מספר דרכון, סיסמה או מספר חשבון בנק, לפי שם השדה או לפי ספרת הביקורת של מספר זהות ישראלי. מספר של כרטיס אשראי העוזר לא מכניס לקישור בכלל, ו-Formy גם לא מקבלת מספר כזה כתשובה בשדה טקסט או מספר.',
  'תיבת הסכמה לקבלת SMS לא מסתמנת מקישור. היא מתאפסת בכל טעינה, כי קישור הוא לא הסכמה של הממלא.',
  `ב${L('bulk_send.mode.sign')} ובקריאת API הערכים נשמרים עם המסמך, והנמען מקבל קישור עם מפתח אישי בלבד.`,
])

export const PRIVACY_ADVICE = Object.freeze([
  'אל תשימו בקישור מספר זהות, מספר דרכון, פרטי חשבון בנק, מידע רפואי, סכום חוב או כל דבר שלא הייתם כותבים בהודעה גלויה.',
  'צריך לזהות את הלקוח? שימו בשדה מוסתר מזהה פנימי שאין לו משמעות מחוץ למערכת שלכם, כמו C-1042, ולא את מספר הזהות שלו.',
  'פרטים רגישים מבקשים מהממלא בשדה בטופס. התשובה עוברת אל Formy עם הטופס, ולא נשארת בכתובת.',
  `ערכים שאסור שישתנו או שייחשפו שולחים ב${L('bulk_send.mode.sign')} (מ-${bulkPlan}) או ב-API.`,
])

/** Official sources for the privacy section, read on the verification date. */
export const PRIVACY_SOURCES = Object.freeze([
  {
    publisher: 'Google',
    title: 'Best practices to avoid sending Personally Identifiable Information (PII)',
    url: 'https://support.google.com/analytics/answer/6366371?hl=en',
    says: 'Google Analytics אוסף את כתובת העמוד בכל צפייה, ו-Google כותבת שגם הנתיב וגם הפרמטרים שבכתובת חייבים להיות בלי מידע מזהה אישי.',
  },
  {
    publisher: 'OWASP',
    title: 'Information exposure through query strings in URL',
    url: 'https://community.owasp.org/vulnerabilities/Information_exposure_through_query_strings_in_url',
    says: 'ערכים שבכתובת נחשפים בכותרת Referer, ביומני שרתים, במחשבים משותפים, בהיסטוריה ובמטמון של הדפדפן ולמי שמציץ במסך, ו-HTTPS לא פותר את זה.',
  },
])

export const LIMIT_ROWS = Object.freeze([
  { limit: 'קישורים מהעוזר בהודעה אחת', value: `עד ${LIMITS.aiLinksPerMessage}, בבקשת AI אחת` },
  { limit: 'אורך קישור שהעוזר מכין', value: `עד ${number(LIMITS.aiLinkMaxLength)} תווים. קישור ארוך מזה לא מוכן, כי שרתים דוחים כתובת ארוכה מדי ואפליקציות של הודעות קוטעות אותה` },
  { limit: `נמענים ב${L('bulk_send.title')} (מ-${bulkPlan})`, value: `עד ${number(LIMITS.bulkRecipients)} במשלוח` },
  { limit: `שדות ממולאים לכל נמען במשלוח (מ-${bulkPlan})`, value: `עד ${LIMITS.bulkPrefillFields}` },
  { limit: 'הזמנות בשעה', value: `${LIMITS.invitationsPerHour} לכל סביבת עבודה, ואחר כך ${L('bulk_send.resume')} (מ-${bulkPlan})` },
  { limit: 'שדות שהעוזר לא ממלא בקישור', value: NOT_FROM_LINK.map((field) => field.label).join(', ') },
  { limit: 'ערך שנזכר במכשיר', value: `עד ${LIMITS.rememberChars} תווים, ${LIMITS.rememberDays} יום, באותו דפדפן` },
])

export const TRIAL_NOTE = `בתקופת הניסיון של ${LIMITS.trialDays} יום, במסלול Basic, ${L('bulk_send.title')} לא כלולה. שאר מה שבעמוד כלול בה.`

export const NOT_SUPPORTED = Object.freeze([
  'קישור ממולא לא מזהה את מי שפותח אותו. כל מי שמחזיק בקישור רואה את הערכים ויכול לשלוח את הטופס.',
  `הוא לא מסתיר ערכים: גם שדה ${L('editor.field_state.hidden')} מקבל את הערך מכתובת שהממלא רואה.`,
  `נעילה של שדה לא חלה על הכתובת. מי שעורך את הכתובת יכול להכניס לשדה ${L('editor.field_state.disabled')} ערך אחר שהשדה מקבל.`,
  `הקישור לא פג תוקף ולא מוגבל לפתיחה אחת. הוא נפתח כל עוד הטופס מפורסם ופתוח לתגובות, עד ${C('חידוש הקישור')}.`,
  `${L('editor.ai_chat.button')} לא שולח קישורים ללקוחות, ולא מכין קישור לרשימה שלמה. לרשימה יש ${L('bulk_send.title')} (מ-${bulkPlan}).`,
  `קוד ה-QR בלשונית ${L('forms.show.nav.share')} לא כולל ערכים ממולאים.`,
  `ל-API אין קריאה שמחזירה קישור ממולא. קישור בונים מכתובת הטופס ומהמזהים, ומסמך ממולא שולחים ב${L('forms.automation.api_title')}.`,
  'הוא לא סימן הסכמה של הממלא: תיבת הסכמה ל-SMS מתאפסת גם כשהיא מופיעה בקישור.',
])

/**
 * Other tools, from their own documentation, read on the verification date.
 * Each row says only what the vendor's page states; "לא מתואר" means the
 * page cited does not describe it, not that the tool lacks it.
 */
export const COMPARISON_READ_AT = PREFILLED_LINKS_VERIFIED_AT
export const COMPARISON_NOTE = `כל שורה אומרת רק מה שכתוב בתיעוד של הכלי עצמו, כפי שנקרא ב-${PREFILLED_LINKS_VERIFIED_LABEL}. ״לא מתואר״ פירושו שהדף שמצוטט לא מתאר את זה, ולא בהכרח שהכלי לא יודע לעשות את זה.`

/** Vendors' own warnings about personal data in prefilled links, from the same pages. */
export const VENDOR_WARNINGS = Object.freeze([
  {
    tool: 'Typeform',
    says: 'ממליצה במפורש לא להעביר בפרמטרים של הקישור סיסמאות, פרטי כרטיס אשראי או בנק ומספרי זהות, כי הם נשמרים בהיסטוריית הדפדפן, ביומני שרתים ובכלים שמחוברים לטופס.',
    url: 'https://help.typeform.com/hc/en-us/articles/360052676612-Using-URL-parameters-formerly-Hidden-Fields',
  },
  {
    tool: 'Cognito Forms',
    says: 'מציינת שבקישור ציבורי ממולא כל הערכים גלויים בכתובת כטקסט רגיל.',
    url: 'https://www.cognitoforms.com/support/65/data-integration/prefilling-a-form',
  },
])

export const COMPARISON_ROWS = Object.freeze([
  {
    tool: 'Formy',
    link: `${L('forms.share.url_prefill.cta')} בלשונית ${L('forms.show.nav.share')}, או קישור אישי מ${L('editor.ai_chat.button')}`,
    lock: `מצב השדה ${L('editor.field_state.disabled')}`,
    hidden: `מצב השדה ${L('editor.field_state.hidden')}`,
    list: `${L('bulk_send.title')} מקובץ CSV, מ-${bulkPlan}, או קריאת API לכל נמען`,
    sources: [],
  },
  {
    tool: 'Google Forms',
    link: '"טופס מלא מראש" ואז "קבלת קישור"',
    lock: 'לא מתוארת בדף העזרה',
    hidden: 'לא מתוארים בדף העזרה',
    list: 'לא מתואר בדף העזרה',
    sources: [
      { label: 'עזרה של Google: שיתוף טופס עם משיבים', url: 'https://support.google.com/docs/answer/2839588?hl=iw' },
    ],
  },
  {
    tool: 'Microsoft Forms',
    link: '"Get Pre-filled URL" ואז "Enable pre-filled answers", מאז מאי 2024',
    lock: 'לא מתוארת בהודעה של Microsoft',
    hidden: 'לא מתוארים',
    list: 'לא מתואר. בדוגמה של Microsoft יוצרים קישור נפרד לכל גרסה',
    sources: [
      { label: 'Microsoft Forms Blog, 17 במאי 2024', url: 'https://techcommunity.microsoft.com/blog/microsoftformsblog/pre-fill-responses-in-your-microsoft-forms/4144232' },
    ],
  },
  {
    tool: 'Jotform',
    link: 'פרמטרים בכתובת לפי השם הייחודי של כל שדה, או Prefill בלשונית Publish',
    lock: 'ב-Prefill משנים את ההרשאה מ-Can Edit ל-Read Only',
    hidden: 'מוסיפים אותם לכתובת לפי השם הייחודי של השדה',
    list: 'Prefill מנתונים ב-Jotform Tables, עד 20 בכל פעם. קישורי Prefill נשמרים עם מפתח ייחודי',
    sources: [
      { label: 'פרמטרים בכתובת', url: 'https://www.jotform.com/help/71-prepopulating-fields-to-your-jotform-via-url-parameters/' },
      { label: 'Manual Prefill', url: 'https://www.jotform.com/help/1806-how-to-prefill-form-fields-with-data-you-provide-with-manual-prefill/' },
      { label: 'Tables Prefill', url: 'https://www.jotform.com/help/1808-how-to-prefill-form-fields-with-data-from-other-tables-with-table-prefill/' },
    ],
  },
  {
    tool: 'Typeform',
    link: 'אין מילוי מראש לשאלות פתוחות. בחלק מהשאלות הסגורות אפשר לבחור תשובה מראש',
    lock: 'לא מתוארת',
    hidden: 'URL parameters, לשעבר Hidden Fields, אחרי הסימן # בכתובת. כלולים בתוכנית החינמית',
    list: 'מערכת CRM שמכינה כתובת לכל נמען',
    sources: [
      { label: 'URL parameters', url: 'https://help.typeform.com/hc/en-us/articles/360052676612-Using-URL-parameters-formerly-Hidden-Fields' },
      { label: 'Can I pre-populate forms?', url: 'https://help.typeform.com/hc/en-us/articles/360039114331-Can-I-pre-populate-forms' },
    ],
  },
  {
    tool: 'Tally',
    link: 'שדה מוסתר שמשמש כתשובת ברירת מחדל של שאלה',
    lock: 'לא מתוארת',
    hidden: 'בלוק Hidden field',
    list: 'כלי CRM או דיוור שמכין לכל נמען כתובת משלו',
    sources: [
      { label: 'Pre-populate form fields', url: 'https://tally.so/help/pre-populate-form-fields' },
      { label: 'Hidden fields', url: 'https://tally.so/help/hidden-fields' },
    ],
  },
  {
    tool: 'Fillout',
    link: 'URL parameters שמשמשים כערך ברירת מחדל של שדה',
    lock: 'ערך מהכתובת אפשר להציג בטקסט או בשדה לקריאה בלבד, דרך answer piping. ערך ברירת מחדל רגיל הממלא יכול לשנות',
    hidden: 'ערך ברירת מחדל עם Hide always',
    list: 'נוסחה ב-Airtable שיוצרת קישור לכל רשומה',
    sources: [
      { label: 'URL parameters', url: 'https://www.fillout.com/help/url-parameters' },
      { label: 'Prefill fields', url: 'https://www.fillout.com/help/prefill-fields' },
      { label: 'Answer piping', url: 'https://www.fillout.com/help/answer-piping' },
      { label: 'Airtable update form', url: 'https://www.fillout.com/help/airtable-update-form' },
    ],
  },
  {
    tool: 'Cognito Forms',
    link: '?entry= בסוף הכתובת, ואחריו JSON עם שמות השדות',
    lock: 'שדות Read-Only, ומילוי מראש הוא אחת הדוגמאות לשימוש בהם',
    hidden: 'שדות Internal שמוצגים רק למנהלים. מילוי שלהם מקישור לא מתואר',
    list: 'לא מתואר בדף המילוי מראש',
    sources: [
      { label: 'Prefilling a form', url: 'https://www.cognitoforms.com/support/65/data-integration/prefilling-a-form' },
      { label: 'Read-only fields', url: 'https://www.cognitoforms.com/support/211/building-forms/read-only-fields' },
    ],
  },
  {
    tool: 'iForms',
    link: 'קישור ייחודי מה-API, שבו יש מפתח ולא ערכים',
    lock: 'הפרמטר is_readonly ב-API',
    hidden: 'לא מתוארים',
    list: 'קובץ אקסל, שורה לכל נמען ועמודה לכל שדה, ושליחה ב-SMS, בוואטסאפ או במייל',
    sources: [
      { label: 'שליחה מקובץ אקסל', url: 'https://www.iforms.co.il/Show_support/266' },
      { label: 'תיעוד ה-API (PDF)', url: 'https://flow.iforms.co.il/iForms_API.pdf?r=128' },
    ],
  },
])

export const FAQ_ITEMS = Object.freeze([
  {
    question: `מה ההבדל בין שדה ${L('editor.field_state.hidden')} לשדה ${L('editor.field_state.disabled')}?`,
    answer: `שדה ${L('editor.field_state.disabled')} מוצג לממלא עם הערך שמולא מראש, והוא לא יכול לשנות אותו בטופס. שדה ${L('editor.field_state.hidden')} לא מוצג בכלל, והערך שהגיע בקישור נשמר בתגובה בלי שהממלא רואה אותו. מחיר שהלקוח מאשר צריך להיות גלוי, ולכן ${L('editor.field_state.disabled')}. מספר לקוח פנימי מתאים ל${L('editor.field_state.hidden')}.`,
  },
  {
    question: 'האם הלקוח יכול לשנות ערך שמילאתי מראש?',
    answer: `בטופס, רק אם השדה לא ${L('editor.field_state.disabled')}. בקישור עצמו כן: הערכים כתובים בכתובת, ומי שמקבל אותה יכול לערוך אותה לפני שהוא פותח את הטופס. כשאסור שערך ישתנה, שולחים ב${L('bulk_send.mode.sign')} (מ-${bulkPlan}, לא בתקופת הניסיון) או ב-API, שבהם הערכים נשמרים עם המסמך ולא עוברים בקישור.`,
  },
  {
    question: 'איפה מוצאים את מזהה השדה ב-Formy?',
    answer: `בעורך, בהגדרות של השדה, בקבוצה ${L('editor.field_panel.field_identifier_integrations')}, עם הכפתור ${L('editor.field_panel.copy_field_id')}. כל המזהים של הטופס מרוכזים בלשונית ${L('forms.show.nav.integrations')}, בחלק ${L('forms.automation.title')}. המזהה לא משתנה כשמשנים את שם השדה.`,
  },
  {
    question: 'איך יוצרים קישור אישי לכל שורה ברשימת לקוחות?',
    answer: `ב${L('bulk_send.title')}, ממסלול ${bulkPlan} (לא בתקופת הניסיון), מורידים את ${L('bulk_send.import.download_template')}, ממלאים שורה לכל לקוח ומעלים את הקובץ. כל עמודה בשם של שדה ממלאת אותו בטופס של אותו לקוח, וכל לקוח מקבל קישור או מסמך משלו. בלי שליחה מרוכזת אפשר לבנות את הקישורים בגיליון, מכתובת הטופס, מזהי השדות והערכים המקודדים, או לבקש מ${L('editor.ai_chat.button')} עד ${LIMITS.aiLinksPerMessage} קישורים בכל הודעה.`,
  },
  {
    question: 'אפשר למלא טופס מראש ממערכת CRM או ממערכת אחרת?',
    answer: `כן, בשתי דרכים. מערכת שבונה קישורים מוסיפה לכתובת הטופס את מזהי השדות ואת הערכים המקודדים, ושולחת ללקוח את הקישור. מערכת שמתחברת ל-API משתמשת ב${L('forms.automation.api_title')} בטופס עם סבב חתימות: הערכים עוברים בגוף הבקשה, והלקוח מקבל הזמנה לחתום על מסמך שכבר מולא.`,
  },
  {
    question: 'אפשר לשים מספר תעודת זהות בקישור?',
    answer: 'לא כדאי. כל מי שרואה את הקישור, בצ׳אט, במייל שהועבר או בהיסטוריית הדפדפן, רואה גם את המספר. עוזר ה-AI של Formy מזהיר כשקישור מכיל מספר זהות. כדי לזהות לקוח, שימו בשדה מוסתר מזהה פנימי, ואת מספר הזהות בקשו מהלקוח בטופס עצמו.',
  },
  {
    question: 'מילוי מראש עובד גם בטופס שמוטמע באתר?',
    answer: 'כן. בטופס מוטמע מוסיפים את אותם פרמטרים לכתובת שבקוד ההטמעה, או ממלאים שדות מקוד האתר עם setField ו-setFields של ה-SDK של Formy. פרמטרי קמפיין מכתובת הדף שבו הטופס מוטמע עוברים לטופס לבד.',
  },
  {
    question: 'אפשר ליצור קוד QR שפותח טופס ממולא?',
    answer: `כן. יוצרים קישור ב${L('forms.share.url_prefill.cta')} ומייצרים ממנו קוד בכל מחולל QR. קוד ה-QR שבלשונית ${L('forms.show.nav.share')} מוביל לקישור הרגיל של הטופס, בלי ערכים. בקוד שתולה במקום ציבורי לא שמים ערך שמזהה אדם.`,
  },
  {
    question: 'מה קורה לקישורים שכבר שלחתי אם אני משנה את הטופס?',
    answer: `שינוי שם של שדה לא משנה את המזהה שלו, והקישורים ממשיכים לעבוד. הפרמטר של שדה שנמחק פשוט לא משפיע. אם שיניתם את הטקסט של אפשרות בחירה, הערך הישן כבר לא תואם, והטופס לא יישלח עד שהממלא יבחר מחדש. ${C('חידוש הקישור')} משנה את כתובת הטופס, וכל הקישורים הישנים מפסיקים לפתוח אותו.`,
  },
  {
    question: 'מה ההבדל בין קישור ממולא מראש לקישור לעריכת תגובה?',
    answer: `קישור ממולא פותח תגובה חדשה שחלק מהשדות שלה כבר מלאים. קישור עריכה, שמופיע אחרי השליחה כשמפעילים ${L('editor.form_settings.submission.editable_submissions')} (מ-Basic), פותח תגובה שכבר נשלחה כדי לתקן אותה. שמירה אוטומטית היא דבר שלישי: היא שומרת טיוטה בדפדפן של הממלא, וממשיכה אותה כשהוא פותח שוב את אותו קישור באותו דפדפן.`,
  },
  {
    question: 'צריך שדה מוסתר כדי לדעת מאיזה קמפיין הגיעה תגובה?',
    answer: 'לא. Formy שומרת עם כל תגובה את פרמטרי ה-UTM ואת מזהי הקליק, כמו gclid ו-fbclid, שהיו בקישור, ומציגה אותם כעמודות בטבלת התגובות ובייצוא. שדה מוסתר צריך רק לערכים משלכם, כמו מספר לקוח או שם סוכן.',
  },
  {
    question: 'העוזר שולח את הקישור ללקוח?',
    answer: `לא. ${L('editor.ai_chat.button')} מכין את הקישור ומציג אותו בכרטיס עם ${L('editor.ai_chat.prefill_links.copy')} ו${L('editor.ai_chat.prefill_links.open')}, וכתוב שם שהקישור לא נשלח לאף אחד. את השליחה עושים בעצמכם, בכל ערוץ.`,
  },
  {
    question: 'כמה זה עולה?',
    answer: `מילוי מראש בקישור ומצבי השדה ${L('editor.field_state.disabled')} ו${L('editor.field_state.hidden')} כלולים בכל המסלולים, כולל Free. קישורים מהעוזר נספרים בבקשות ה-AI החודשיות של המסלול (${freeAiRequests} ב-Free). ${L('bulk_send.title')} עם עמודות לכל נמען, ומספר רץ או מזהה ייחודי לכל תגובה, זמינים מ-${bulkPlan}, ושליחה מרוכזת לא כלולה בתקופת הניסיון.`,
  },
  {
    question: 'Google Forms מאפשר לנעול שדה שמולא מראש?',
    answer: `דף העזרה של Google על "טופס מלא מראש", כפי שנקרא ב-${PREFILLED_LINKS_VERIFIED_LABEL}, מתאר איך יוצרים את הקישור ולא מתאר אפשרות לנעול ערך שמולא. ב-Formy נועלים ערך במצב השדה ${L('editor.field_state.disabled')}.`,
  },
])

export const RELATED_LINKS = Object.freeze([
  { to: '/features/send-for-signature', label: 'שליחה לחתימה, סבב חתימות ושליחה מרוכזת' },
  { to: '/guides/employee-onboarding', label: 'מדריך תהליך: קישור אישי לכל עובד חדש, מהפרטים ועד ההסכם החתום' },
  { to: '/features/ai-form-builder', label: 'בניית טופס עם AI' },
  { to: '/features/embed-forms', label: 'הטמעת טופס באתר' },
  { to: '/features/qr-code-forms', label: 'טופס עם קוד QR' },
  { to: '/features/form-analytics', label: 'אנליטיקה ופרמטרי UTM לטופס' },
  { to: '/features/privacy-compliance', label: 'פרטיות בטפסים' },
  { to: '/features/crm-integration', label: 'חיבור טפסים ל-CRM' },
  { to: '/features/save-and-resume', label: 'שמירה אוטומטית והמשך מילוי' },
])
