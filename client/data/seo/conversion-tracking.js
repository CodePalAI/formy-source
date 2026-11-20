/**
 * @fileoverview /features/conversion-tracking: a form owner's own Google
 * Analytics 4, Meta Pixel or Google Tag Manager on a Formy form ("מעקב המרות
 * בטופס", "פיקסל פייסבוק בטופס"), loaded only after the respondent agrees.
 *
 * Capability manifest id `tracking-consent` (client/data/capabilities.js).
 * Everything the page says the product does is read from the code that does it:
 *   - the tools and the editor's labels: FormAnalyticsSettings.vue and he.json;
 *   - what loads and which events fire: FormAnalyticsScript.vue;
 *   - when, and how the respondent's decision is kept:
 *     lib/privacy/form-tracking-consent.js and FormTrackingConsent.vue, and
 *     OpenCompleteForm.vue, which reports a submission only after the server
 *     accepted it;
 *   - never inside an embed (useIsIframe) and never under the protected
 *     preset (api/app/Service/Privacy/FormPrivacyPolicy.php);
 *   - the plan gate: `analytics` in api/config/plans.php, re-applied when the
 *     form is served (PublicFormController::show through FormCleaner);
 *   - the campaign parameters kept with every response:
 *     api/app/Service/Forms/SubmissionAttribution.php.
 *
 * Every number, plan, interface label and source the page states lives in
 * this file, and test/unit/conversion-tracking-page.test.ts pins each one to
 * what makes it true, so the page fails its test before it says something the
 * product stopped doing.
 *
 * Brief and claims ledger: docs/seo/briefs/features/conversion-tracking.md.
 * Author: Tomer Gal (CTO). Approval: approved by Tomer Gal (CTO) — standing
 * approval, 2026-10-16.
 */

import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix.js'
import { ATTRIBUTION_MAX_VALUE_LENGTH, ATTRIBUTION_PARAMETERS } from '../../lib/forms/submissionAttribution.js'
import { TRACKING_PROVIDER_LABELS } from '../../lib/privacy/form-tracking-consent.js'

export const CONVERSION_TRACKING_PATH = '/features/conversion-tracking'

/**
 * The page's capability ids (page provenance), including the ones it says are
 * not available on formy.co.il: `custom-code` runs only on a connected custom
 * domain and `custom-domain` is switched off in production, so the page is
 * re-checked the day either changes.
 */
export const CONVERSION_TRACKING_CAPABILITIES = Object.freeze([
  'tracking-consent',
  'form-analytics',
  'submission-attribution',
  'embed-form',
  'url-prefill',
  'per-recipient-values',
  'bulk-send',
  'form-password',
  'signing-flow',
  'webhook',
  'automation-platforms',
  'responses-view',
  'responses-export',
  'google-sheets',
  'custom-code',
  'custom-domain',
])

/**
 * First published (the day the page went live), and the day every fact below was last
 * checked against production. The page's dateModified is the later of the two, so it
 * never precedes publication.
 */
export const CONVERSION_TRACKING_PUBLISHED_AT = '2026-10-17'
export const CONVERSION_TRACKING_VERIFIED_AT = '2026-11-20'
export const CONVERSION_TRACKING_VERIFIED_LABEL = '20 בנובמבר 2026'
export const CONVERSION_TRACKING_MODIFIED_AT = CONVERSION_TRACKING_VERIFIED_AT > CONVERSION_TRACKING_PUBLISHED_AT ? CONVERSION_TRACKING_VERIFIED_AT : CONVERSION_TRACKING_PUBLISHED_AT

/**
 * The version the facts were checked against. On 2026-11-20 that was the code of the release that
 * limits Google Tag Manager to the owner's own domain and sets each tool's id format (43d390553),
 * which ships with this text; the check before it read production at e4d7894e0.
 */
export const VERIFIED_PRODUCTION_VERSION = '43d390553'

/**
 * The day Google's, Meta's and the other tools' documentation and the law's text were read.
 * The product checks of 2026-11-15 and 2026-11-20 did not read them again, so they keep their own date.
 */
export const SOURCES_READ_AT = '2026-10-16'
export const SOURCES_READ_LABEL = '16 באוקטובר 2026'

/**
 * What FormAnalyticsScript.vue sends. A tool loads only after the respondent
 * agreed; the submit event fires only after the server accepted the response.
 */
export const EVENTS = Object.freeze({
  metaLoad: 'PageView',
  metaSubmit: 'Lead',
  gaLoad: 'page_view',
  gaSubmit: 'form_submit',
  gtmSubmit: 'form_submit',
})

/** The parameters Formy adds to the Google Analytics and Tag Manager submit events. */
export const EVENT_PARAMETERS = Object.freeze(['form_id', 'form_slug'])

/**
 * The id format of each tool, as FormAnalyticsPolicy.php and lib/forms/form-analytics.js check it
 * when the setting is saved and again before the tool loads. G- and GTM- ids typed in lower case
 * are stored in upper case.
 */
export const TRACKING_ID_FORMATS = Object.freeze({
  meta_pixel: { pattern: '/^[0-9]{10,20}$/', text: 'מספר של 10 עד 20 ספרות' },
  google_analytics: { pattern: '/^G-[A-Z0-9]{4,20}$/', text: 'G-\u200E ואחריו 4 עד 20 אותיות לטיניות או ספרות' },
  gtm: { pattern: '/^GTM-[A-Z0-9]{4,12}$/', text: 'GTM-\u200E ואחריו 4 עד 12 אותיות לטיניות או ספרות' },
})

/** Where Google Tag Manager loads: the same rule as the custom code tab. */
const GTM_OWN_DOMAIN = 'Google Tag Manager נטען רק בטופס שמוצג בדומיין משלכם, ולא בכתובת של Formy, וחיבור דומיין כבוי כרגע בשירות'

/** Where the respondent's decision is kept in their browser (form-tracking-consent.js). */
export const CONSENT_STORAGE_PREFIX = 'formy_form_tracking_consent'

/** The 14-day Basic trial an account can start once (api/config/formy.php `plan_trial`). */
export const BASIC_TRIAL_DAYS = 14

/** The campaign parameters kept with each response: the product's own list. */
export const CAMPAIGN_PARAMETERS = ATTRIBUTION_PARAMETERS
export const CAMPAIGN_VALUE_MAX_LENGTH = ATTRIBUTION_MAX_VALUE_LENGTH

/** The tool names the respondent reads in the prompt, exactly as the form shows them. */
export const PROMPT_PROVIDER_NAMES = TRACKING_PROVIDER_LABELS

/**
 * Interface labels the page quotes, keyed by their i18n path. The page writes
 * them through this map so a label is spelled one way, and the test compares
 * each with he.json.
 */
export const UI_LABELS = Object.freeze({
  'editor.settings_button': 'הגדרות',
  'editor.settings_modal.analytics': 'אנליטיקה',
  'editor.settings_modal.privacy': 'פרטיות',
  'editor.settings_modal.submission': 'שליחה ותגובות',
  'editor.settings_modal.custom_code': 'קוד מותאם',
  'forms.stats.settings.provider_label': 'מערכת אנליטיקה',
  'forms.stats.settings.providers.meta_pixel': 'Meta Pixel (פיקסל של מטא)',
  'forms.stats.settings.providers.google_analytics': 'Google Analytics (גוגל אנליטיקס)',
  'forms.stats.settings.providers.gtm': 'Google Tag Manager (מנהל התגים של גוגל)',
  'forms.stats.settings.pixel_id': 'מזהה Pixel',
  'forms.stats.settings.measurement_id': 'מזהה מדידה',
  'forms.stats.settings.container_id': 'מזהה קונטיינר',
  'editor.form_settings.analytics.status_connected': 'מחובר',
  'editor.form_settings.analytics.status_incomplete': 'חסר מזהה',
  'forms.tracking_consent.title': 'הבחירה שלכם לגבי מדידה בטופס הזה',
  'forms.tracking_consent.accept': 'אישור מדידה',
  'forms.tracking_consent.decline': 'בלי מדידה',
  'plan_limits.plan_labels.basic': 'בייסיק',
  'plan_limits.scenarios.analytics.title': 'שדרגו לאנליטיקה מלאה',
  'editor.form_settings.privacy.preset_title': 'רמת איסוף המידע',
  'editor.form_settings.privacy.preset_protected_title': 'שאלון מוגן',
  'editor.form_settings.privacy.change_analytics': 'קודי המעקב (Google Analytics / Meta / GTM) לא ייטענו בטופס',
  'editor.form_settings.submission.ending_action_redirect': 'הפניה לכתובת אחרת',
  'forms.show.nav.submissions': 'תגובות',
  'forms.show.nav.share': 'שיתוף',
  'forms.show.nav.analytics': 'אנליטיקה',
  'forms.share.url_prefill.cta': 'מילוי מראש ב-URL',
  'bulk_send.title': 'שליחה מרוכזת',
  'bulk_send.mode.fill': 'שליחה למילוי',
  'forms.submissions.attribution.utm_source': 'מקור',
  'forms.submissions.attribution.utm_campaign': 'קמפיין',
  'forms.submissions.attribution.gclid': 'מזהה קליק Google',
  'forms.submissions.attribution.fbclid': 'מזהה קליק Meta',
})

/**
 * The prompt's text as the respondent reads it, from he.json
 * (forms.tracking_consent.description), with the tool's name filled in the way
 * FormTrackingConsent.vue fills it. Shown as a quotation, not as a label.
 */
export const PROMPT_DESCRIPTION_TEMPLATE = 'בעל הטופס משתמש ב־{provider} כדי למדוד ביקורים ושליחות. הכלי הזה שייך לבעל הטופס ולא ל-Formy. אפשר למלא ולשלוח את הטופס גם בלי זה.'
export const PROMPT_EXAMPLE = Object.freeze({
  title: UI_LABELS['forms.tracking_consent.title'],
  description: PROMPT_DESCRIPTION_TEMPLATE.replace('{provider}', TRACKING_PROVIDER_LABELS.meta_pixel),
  buttons: [UI_LABELS['forms.tracking_consent.decline'], UI_LABELS['forms.tracking_consent.accept']],
})

/**
 * Real screenshots of the product, with invented demo data. Both were captured
 * for the help center (plan item #31) on 2026-10-17, from a local run of the
 * seo-geo-integration trunk with production's switches, and are reused here
 * (plan item #34): the same files and bytes, with the alt text of their source
 * (`source` says where; test/unit/conversion-tracking-page.test.ts compares the
 * two) and a caption written for this page. The settings tab is the page's
 * primaryImageOfPage.
 */
export const SCREENSHOTS = Object.freeze({
  settings: Object.freeze({
    webp: '/img/product/help-analytics-settings-he.webp',
    jpg: '/img/product/help-analytics-settings-he.jpg',
    width: 1200,
    height: 553,
    source: 'data/help/screenshots.js#analyticsSettings',
    alt: 'הלשונית "אנליטיקה" בהגדרות של טופס ב-Formy, עם הכפתור "עזרה" ליד הכותרת. בחלק "מערכת אנליטיקה" נבחר "Google Analytics (גוגל אנליטיקס)" מבין שלוש האפשרויות, וליד הכותרת המצב "מחובר". בשדה "מזהה מדידה" כתוב מזהה לדוגמה שמתחיל ב-G-, ומתחתיו "את מזהה המדידה תמצאו ב-Google Analytics."',
    caption: 'הלשונית "אנליטיקה" בהגדרות הטופס: בוחרים כלי מדידה אחד ומדביקים את המזהה שלו, והמצב משתנה ל"מחובר". המזהה בצילום הוא דוגמה. צילום מסך מהמוצר, עם נתונים בדויים.',
  }),
  consentPhone: Object.freeze({
    webp: '/img/product/help-tracking-consent-phone-he.webp',
    jpg: '/img/product/help-tracking-consent-phone-he.jpg',
    width: 585,
    height: 1266,
    source: 'data/help/screenshots.js#trackingConsentPhone',
    alt: 'טופס בעברית בטלפון, ובתחתית המסך החלונית "הבחירה שלכם לגבי מדידה בטופס הזה": בעל הטופס משתמש ב־Google Analytics כדי למדוד ביקורים ושליחות, הכלי שייך לבעל הטופס ולא ל-Formy, ואפשר למלא ולשלוח את הטופס גם בלי זה. מתחת הכפתורים "בלי מדידה" ו"אישור מדידה".',
    caption: 'אותה בקשה בטלפון, בטופס שמחובר אליו Google Analytics. עד שלוחצים "אישור מדידה" הכלי לא נטען. צילום מסך מהמוצר בהרצה מקומית, עם נתונים בדויים.',
  }),
})

/** One more sentence for the page's provenance note (components/global/ContentProvenanceNote.vue). */
export const PROVENANCE_EXTRA = `התיעוד של Google, של מטא ושל הכלים האחרים, ונוסח החוק באתר הכנסת, נקראו ב-${SOURCES_READ_LABEL}.`

const L = (key) => {
  const label = UI_LABELS[key]
  if (!label) throw new Error(`Unknown interface label ${key}`)
  return `״${label}״`
}

const number = (value) => new Intl.NumberFormat('he-IL').format(value)

const TIERS = FALLBACK_PLAN_MATRIX.tiers
const TIER_ORDER = FALLBACK_PLAN_MATRIX.tier_order
const TIER_NAMES = Object.freeze({ free: 'Free', lite: 'Lite', basic: 'Basic', pro: 'Pro', enterprise: 'Unlimited (ללא הגבלה)' })
const SHORT_NAMES = Object.freeze({ free: 'Free', lite: 'Lite', basic: 'Basic', pro: 'Pro', enterprise: 'Unlimited' })

const tiersWith = (feature) => TIER_ORDER.filter((tier) => TIERS[tier].features[feature] === true)
const lowestWith = (feature) => tiersWith(feature)[0]

/** "Basic,‏ Pro ו-Unlimited", from the plan matrix. */
const joinTiers = (tiers) => {
  const names = tiers.map((tier) => SHORT_NAMES[tier])
  return names.length > 1 ? `${names.slice(0, -1).join(',‏ ')} ו-${names[names.length - 1]}` : names[0]
}
export const ANALYTICS_TIERS_PHRASE = joinTiers(tiersWith('analytics'))
export const ANALYTICS_LOWEST_PLAN = SHORT_NAMES[lowestWith('analytics')]
const protectedPlan = SHORT_NAMES[lowestWith('protected_questionnaire')]
const redirectPlan = SHORT_NAMES[lowestWith('redirect_url')]

const priceText = (tier) => {
  const { monthly, yearly } = TIERS[tier].price
  if (monthly === null || monthly === undefined) return 'לפי הצעת מחיר'
  if (monthly === 0) return '₪0'
  return `₪${number(monthly)} לחודש, או ₪${number(yearly)} לחודש בחיוב שנתי`
}

export const PAGE = Object.freeze({
  title: 'מעקב המרות בטופס: Google Analytics, פיקסל מטא ו-GTM',
  description: `ב-Formy מחברים לטופס Google Analytics או פיקסל של מטא ממסלול ${ANALYTICS_LOWEST_PLAN}, ו-GTM רק בדומיין משלכם, שחיבורו כבוי כרגע. הכלי נטען באישור הממלא ושולח Lead או form_submit.`,
  eyebrow: 'יכולות Formy · מדידה',
  heading: 'מעקב המרות בטופס: Google Analytics, פיקסל של מטא ו-GTM, אחרי שהממלא מאשר',
  breadcrumb: 'מעקב המרות בטופס',
  answer: `מעקב המרות בטופס הוא רישום של כל שליחה של הטופס בכלי המדידה שלכם, כדי לדעת איזה קמפיין הביא את הפניות. ב-Formy מחברים לטופס Google Analytics 4 או Meta Pixel בעורך: ב${L('editor.settings_button')}, בלשונית ${L('editor.settings_modal.analytics')}. ${GTM_OWN_DOMAIN}. הכלי נטען רק אחרי שמי שממלא לוחץ ${L('forms.tracking_consent.accept')}, ואחרי כל שליחה שהשרת קיבל הוא מקבל אירוע: ${EVENTS.metaSubmit} בפיקסל של מטא, ו-${EVENTS.gaSubmit} ב-Google Analytics וב-Tag Manager.`,
  statement: `נכון ל-${CONVERSION_TRACKING_VERIFIED_LABEL}, Formy (פורמי) מחברת לכל טופס כלי מדידה אחד, במסלולי ${ANALYTICS_TIERS_PHRASE}, וגם בתקופת הניסיון של ${BASIC_TRIAL_DAYS} יום. בטופס שמוטמע באתר אחר, ובטופס במצב ${L('editor.form_settings.privacy.preset_protected_title')}, הכלי לא נטען בכלל. Formy לא שולחת אירועים מהשרת: אין חיבור ל-Conversions API של מטא או ל-Measurement Protocol של Google.`,
})

/** The short facts beside the opening answer. */
export const QUICK_FACTS = Object.freeze([
  { term: 'כלים', detail: 'Google Analytics 4 או Meta Pixel, כלי אחד לכל טופס. Google Tag Manager רק בטופס שמוצג בדומיין משלכם, וחיבור דומיין כבוי כרגע בשירות' },
  { term: 'איפה מחברים', detail: `בעורך: ${L('editor.settings_button')}, לשונית ${L('editor.settings_modal.analytics')}, ${L('forms.stats.settings.provider_label')}` },
  { term: 'מתי נטען', detail: `רק אחרי ${L('forms.tracking_consent.accept')}. מי שבוחר ${L('forms.tracking_consent.decline')} ממלא ושולח כרגיל` },
  { term: 'אירוע השליחה', detail: `${EVENTS.metaSubmit} במטא; ${EVENTS.gaSubmit} ב-Google Analytics וב-Tag Manager, עם ${EVENT_PARAMETERS.join(' ו-')}` },
  { term: 'בהטמעה באתר', detail: 'לא נטען. מודדים באתר שלכם, עם אירוע השליחה של ה-SDK' },
  { term: 'מצד השרת', detail: 'אין Conversions API ואין Measurement Protocol' },
  { term: 'מסלול', detail: `${ANALYTICS_LOWEST_PLAN} ומעלה, כולל תקופת הניסיון` },
])

export const SECTION_NAV = Object.freeze([
  { id: 'what', label: 'מה זה' },
  { id: 'howto', label: 'איך מחברים' },
  { id: 'events', label: 'אילו אירועים נשלחים' },
  { id: 'consent', label: 'הסכמת הממלא' },
  { id: 'data', label: 'מה הכלי מקבל' },
  { id: 'check', label: 'איך בודקים' },
  { id: 'embed', label: 'טופס מוטמע' },
  { id: 'ads', label: 'Google Ads ומטא' },
  { id: 'limits', label: 'מגבלות ומסלולים' },
  { id: 'examples', label: 'דוגמאות' },
  { id: 'not', label: 'מה זה לא עושה' },
  { id: 'law', label: 'פרטיות וחוק' },
  { id: 'compare', label: 'בכלים אחרים' },
  { id: 'faq', label: 'שאלות נפוצות' },
])

export const WHAT_PARAGRAPHS = Object.freeze([
  'המרה, בשפה של פרסום, היא הפעולה שקמפיין נועד להביא. בטופס לידים, בטופס הרשמה או בבקשה להצעת מחיר, ההמרה היא שליחה של הטופס. כדי שמטא או Google ידעו כמה שליחות הביא כל קמפיין, ויוכלו לכוון אליו את התקציב, הכלי שלהן צריך לראות את השליחה.',
  'ב-Formy זה לא דורש קוד. בוחרים כלי בהגדרות הטופס ומדביקים את המזהה שלו. מי שפותח את הטופס בקישור רואה בתחתית המסך שאלה אחת, עם שם הכלי. אם הוא מאשר, הכלי נטען ורושם צפייה בעמוד, ואחרי שהשרת קיבל את השליחה הוא רושם המרה. אם הוא בוחר שלא, או לא עונה בכלל, הטופס עובד כרגיל ושום דבר לא נטען.',
  `לכן הכלי שלכם יספור תמיד פחות שליחות ממה שרואים ב${L('forms.show.nav.submissions')} של הטופס: ההפרש הוא מי שלא אישר, ומי שמילא את הטופס כשהוא מוטמע באתר. זו ההסכמה שעובדת, לא תקלה.`,
])

/** One visit, in order: the page's at-a-glance flow. */
export const JOURNEY = Object.freeze([
  { who: 'הממלא', what: 'פותח את הטופס בקישור. שום כלי של בעל הטופס עוד לא נטען.' },
  { who: 'Formy', what: `מציגה בתחתית המסך את השאלה ${L('forms.tracking_consent.title')}, עם שם הכלי ושני כפתורים באותו גודל: ${L('forms.tracking_consent.decline')} ו${L('forms.tracking_consent.accept')}.` },
  { who: 'הממלא', what: `לוחץ ${L('forms.tracking_consent.accept')}. ההחלטה נשמרת בדפדפן שלו לטופס הזה, והכלי נטען ושולח צפייה בעמוד: ${EVENTS.metaLoad} במטא, ${EVENTS.gaLoad} ב-Google Analytics.` },
  { who: 'הממלא', what: `שולח את הטופס. אחרי שהשרת שמר את התשובה, הכלי מקבל את אירוע ההמרה: ${EVENTS.metaSubmit} או ${EVENTS.gaSubmit}.` },
  { who: 'בביקור הבא', what: 'באותו דפדפן השאלה לא חוזרת, והכלי נטען או לא נטען לפי ההחלטה שנשמרה.' },
])

/** The setup procedure: the visible <ol> and the HowTo structured data. */
export const SETUP_STEPS = Object.freeze([
  {
    name: 'מעתיקים את המזהה מהכלי',
    text: 'בפיקסל של מטא: מזהה הפיקסל, מספר ארוך שמופיע ב-Events Manager. ב-Google Analytics 4: מזהה המדידה של ה-data stream, שמתחיל ב-G-\u200E. ב-Google Tag Manager, בטופס שמוצג בדומיין משלכם, שחיבורו כבוי כרגע: מזהה הקונטיינר, שמתחיל ב-GTM-\u200E.',
  },
  {
    name: 'פותחים את הגדרות הטופס',
    text: `בעורך לוחצים ${L('editor.settings_button')} ועוברים ללשונית ${L('editor.settings_modal.analytics')}. במסלולי Free ו-Lite מופיע שם התג ${L('plan_limits.plan_labels.basic')}, ובחירה של כלי פותחת את החלון ${L('plan_limits.scenarios.analytics.title')}.`,
  },
  {
    name: 'בוחרים כלי אחד',
    text: `ב${L('forms.stats.settings.provider_label')} בוחרים ${L('forms.stats.settings.providers.meta_pixel')}, ${L('forms.stats.settings.providers.google_analytics')} או ${L('forms.stats.settings.providers.gtm')}. אפשר לבחור רק אחד. ב-Google Tag Manager אפשר להגדיר כמה כלים בתוך הקונטיינר, אבל ${GTM_OWN_DOMAIN}.`,
  },
  {
    name: 'מדביקים את המזהה',
    text: `בשדה שנפתח, ${L('forms.stats.settings.pixel_id')}, ${L('forms.stats.settings.measurement_id')} או ${L('forms.stats.settings.container_id')}, מדביקים את המזהה. מזהה Pixel הוא ${TRACKING_ID_FORMATS.meta_pixel.text}; מזהה מדידה הוא ${TRACKING_ID_FORMATS.google_analytics.text}; מזהה קונטיינר הוא ${TRACKING_ID_FORMATS.gtm.text}. כשהמזהה תקין המצב משתנה ל${L('editor.form_settings.analytics.status_connected')}, וכל עוד הוא חסר מופיע ${L('editor.form_settings.analytics.status_incomplete')}.`,
  },
  {
    name: 'מוודאים שהשינוי נשמר',
    text: 'העורך שומר את השינוי בעצמו. מאותו רגע, כל מי שפותח את הטופס בקישור מתבקש לאשר מדידה לפני שהכלי נטען.',
  },
  {
    name: 'שולחים תשובת ניסיון',
    text: `פותחים את קישור הטופס בדפדפן רגיל, בלי חוסם פרסומות, לוחצים ${L('forms.tracking_consent.accept')} ושולחים תשובה. בכלי בודקים שהגיעו הצפייה ואירוע ההמרה, כמו שמוסבר בהמשך בסעיף הבדיקה, ומוחקים את תשובת הניסיון מרשימת ה${L('forms.show.nav.submissions')}.`,
  },
  {
    name: 'מגדירים את ההמרה בכלי',
    text: `ב-Google Analytics מסמנים את ${EVENTS.gaSubmit} כאירוע מפתח (key event). במטא, ${EVENTS.metaSubmit} הוא אירוע סטנדרטי שאפשר לבחור כיעד של קמפיין לידים. ב-Tag Manager (בטופס שמוצג בדומיין משלכם, שחיבורו כבוי כרגע) יוצרים טריגר מסוג Custom Event בשם ${EVENTS.gtmSubmit} ומחברים אליו את התגים.`,
  },
])

/**
 * The steps as the HowTo JSON-LD gives them. The visible text carries bidi marks (after "G-" and "GTM-", and between
 * two Latin runs) so it displays in order in right-to-left text; machine-read text carries none (the coordinator's
 * rulings of 20 Nov 2026, 12:11 and 12:25), so they are taken out here and in FAQ_ITEMS_FOR_SCHEMA.
 */
export const withoutBidiMarks = (text) => String(text).replace(/[\u200E\u200F]/g, '')
export const SETUP_STEPS_FOR_SCHEMA = Object.freeze(SETUP_STEPS.map((step) => Object.freeze({
  ...step,
  name: withoutBidiMarks(step.name),
  text: withoutBidiMarks(step.text),
})))

/** Under the steps: what changes the picture. */
export const SETUP_NOTES = Object.freeze([
  `השם ${L('editor.settings_modal.analytics')} מופיע בשני מקומות. הלשונית בהגדרות העורך היא החיבור לכלי שלכם. המסך ${L('forms.show.nav.analytics')} בניהול הטופס הוא הספירה המובנית של Formy: צפיות, אחוז השלמה ומקורות תנועה, בלי כלי חיצוני.`,
  `אם הטופס מוגדר ל${L('editor.form_settings.submission.ending_action_redirect')} אחרי השליחה (זמין מ-${redirectPlan}), הדפדפן מתחיל לעבור לכתובת החדשה באותו רגע שבו נשלח אירוע ההמרה, ולכן לא כל אירוע מובטח. מדידה בעמוד התודה של האתר שלכם אמינה יותר במקרה הזה.`,
])

/** One row per tool: what Formy sends, and what the tool may add by itself. */
export const EVENT_ROWS = Object.freeze([
  {
    tool: 'Meta Pixel',
    load: EVENTS.metaLoad,
    submit: EVENTS.metaSubmit,
    params: 'בלי פרמטרים: בלי ערך, בלי מטבע ובלי התשובות',
    more: 'לפי מטא, הפיקסל שולח גם לחיצות על כפתורים ונתונים על העמוד, ואם הפעלתם בהגדרות הפיקסל התאמה מתקדמת אוטומטית, גם פרטים כמו מייל וטלפון מהשדות, אחרי גיבוב (hash)',
  },
  {
    tool: 'Google Analytics 4',
    load: EVENTS.gaLoad,
    submit: EVENTS.gaSubmit,
    params: `${EVENT_PARAMETERS[0]} (המספר של הטופס ב-Formy) ו-${EVENT_PARAMETERS[1]} (השם שלו בקישור)`,
    more: 'אירועי Enhanced measurement שהפעלתם ב-data stream, כמו גלילה וקליקים יוצאים. אם מופעל שם גם Form interactions, ל-Google יש אירוע form_submit משלה באותו שם',
  },
  {
    tool: 'Google Tag Manager',
    load: 'האירועים שהקונטיינר שולח בטעינה',
    submit: `${EVENTS.gtmSubmit}, כ-push ל-dataLayer`,
    params: EVENT_PARAMETERS.join(' ו-'),
    more: 'כל תג שהגדרתם בקונטיינר, לפי הטריגרים שלו: Google Analytics, פיקסל, Google Ads ועוד. נטען רק בטופס שמוצג בדומיין משלכם',
  },
])

export const EVENT_NOTES = Object.freeze([
  'אירוע ההמרה נשלח רק אחרי שהשרת שמר את התשובה. לחיצה על כפתור השליחה שנעצרה בגלל שדה חסר, או שליחה שנכשלה, לא נספרות.',
  'בטופס של כמה עמודים לא נשלח אירוע לכל עמוד, ואין אירוע להתחלת מילוי. בטופס מוטמע, ה-SDK מודיע לאתר שלכם גם על כל מעבר עמוד.',
  `ל-Google Analytics יש אירוע form_submit מובנה משלה, ב-Enhanced measurement. האירוע של Formy הוא זה שנושא את ${EVENT_PARAMETERS[1]}. כשבודקים, ודאו שכל שליחה נספרת פעם אחת.`,
])

/** How the respondent is asked, and what happens to their answer. */
export const CONSENT_FACTS = Object.freeze([
  { term: 'מתי שואלים', detail: 'כשהטופס נפתח בקישור, לפני שהכלי נטען. עד שהממלא בוחר, שום דבר לא נטען, וגם אם הוא שולח בלי לבחור שום דבר לא נמדד.' },
  { term: 'מה הוא רואה', detail: `פס בתחתית המסך עם הכותרת ${L('forms.tracking_consent.title')}, שם הכלי והמשפט שהכלי שייך לבעל הטופס ולא ל-Formy. הכפתור ${L('forms.tracking_consent.decline')} בא ראשון, ושני הכפתורים באותו גודל.` },
  { term: 'אם הוא לא מסכים', detail: 'הוא ממלא ושולח את הטופס כרגיל. הכלי לא נטען, ואירוע לא נשלח.' },
  { term: 'איפה זה נשמר', detail: 'בדפדפן של הממלא, לכל טופס בנפרד: טופס אחר שואל מחדש. להחלטה אין תאריך תפוגה. כשהדפדפן חוסם אחסון, למשל Safari עם חסימת עוגיות, ההחלטה חלה רק על הביקור הזה.' },
  { term: 'אם הוא מתחרט', detail: 'בטופס אין כפתור לשינוי ההחלטה. ממלא שרוצה לבטל מוחק את נתוני האתר formy.co.il בדפדפן, ובביקור הבא נשאל שוב. אתם לא יכולים לאפס את ההחלטה בשבילו.' },
  { term: 'אותות הסכמה ל-Google', detail: 'Formy לא שולחת אותות Consent Mode (הפקודה gtag consent). ההסכמה כאן עובדת כך שהכלי לא נטען בכלל לפני האישור.' },
])

/** Where the tool never loads. */
export const NEVER_LOADS = Object.freeze([
  'בטופס שמוטמע באתר אחר, בהטמעה רגילה ובחלון קופץ: שם הטופס נפתח בתוך iframe, ול-Formy אין דרך לדעת מה האתר העוטף כבר שאל את הגולש. במקרה הזה גם השאלה לא מופיעה.',
  `בטופס במצב ${L('editor.form_settings.privacy.preset_protected_title')}, בלשונית ${L('editor.settings_modal.privacy')} תחת ${L('editor.form_settings.privacy.preset_title')} (מ-${protectedPlan}). העורך מציין את זה במפורש: ${L('editor.form_settings.privacy.change_analytics')}. ההגדרה שלכם נשמרת, וחוזרת כשמכבים את המצב.`,
  'בקישורי חתימה שנשלחים בסבב חתימות. הם נפתחים בעמוד חתימה נפרד, שלא טוען את הכלי.',
  `כשהמסלול יורד מתחת ל-${ANALYTICS_LOWEST_PLAN}. ההגדרה נשמרת, אבל הטופס מפסיק לטעון את הכלי עד שהמסלול חוזר.`,
])

/** What a tool receives once it loads, and the facts behind it. */
export const DATA_FACTS = Object.freeze([
  'אחרי האישור הכלי מקבל מה שהוא מקבל בכל אתר: כתובת העמוד, העמוד הקודם, פרטי דפדפן ומכשיר, ועוגיות משלו בדומיין formy.co.il. במטא אלה _fbp, ו-_fbc כשהקישור הגיע עם fbclid. ב-Google Analytics אלה _ga ועוגייה ששמה מתחיל ב-_ga_.',
  `כתובת העמוד כוללת את כל מה שכתוב בקישור: ערכים שמילאתם מראש בקישור אישי, הערכים של כל נמען ב${L('bulk_send.mode.fill')} מתוך ${L('bulk_send.title')}, ופרמטרי קמפיין. Google כותבת שגם הנתיב וגם הפרמטרים בכתובת חייבים להיות בלי מידע מזהה אישי.`,
  'ב-Google Analytics 4 אפשר להסתיר ערכים לפני שהם יוצאים מהדפדפן: בהגדרות ה-data stream, ב-Redact data, מוסיפים את שמות הפרמטרים להסתרה. הסתרת כתובות מייל מופעלת מראש בנכסים חדשים, ו-Google מגדירה אותה כמאמץ בלבד, בלי הבטחה.',
  'Formy טוענת את קוד הבסיס הסטנדרטי של מטא, בלי ההוראה שמטא מציעה לכיבוי השליחה של לחיצות על כפתורים ונתוני עמוד, ולכן לפי התיעוד של מטא הפיקסל שולח גם אותם. אם הפעלתם בהגדרות הפיקסל ב-Events Manager התאמה מתקדמת אוטומטית, הוא גם מחפש בעמוד שדות כמו מייל, טלפון ושם, ושולח אותם אחרי גיבוב בדפדפן. באותן הגדרות גם מכבים אותה.',
  'התנאים של מטא לכלי העסקים שלה (Business Tools Terms) מחייבים הודעה ברורה בכל עמוד שבו הפיקסל פועל, עם קישור להסבר על איסוף המידע ועל הדרך לבקש שהמידע לא ייאסף ולא ישמש לפרסום מותאם. הם גם אוסרים לשלוח למטא מידע על ילדים מתחת לגיל 13, מידע רפואי או פיננסי ומידע רגיש אחר. השאלה של Formy מציינת את הכלי ומאפשרת לסרב, אבל היא לא ההודעה הזו: הוסיפו בטופס בלוק טקסט עם קישור למדיניות הפרטיות שלכם.',
])

export const DATA_ADVICE = Object.freeze([
  'בטופס שיש בו כלי מדידה, אל תשימו בקישור שם, מייל, טלפון, מספר זהות או כל פרט מזהה אחר. צריך לזהות לקוח? שימו בשדה מוסתר מזהה פנימי שאין לו משמעות מחוץ למערכת שלכם.',
  'טופס שאוסף מידע רפואי, פיננסי או מידע על ילדים: שקלו בלי פיקסל בכלל, או מצב שאלון מוגן.',
  'כתובת ההפניה אחרי שליחה יכולה לכלול תשובות מהטופס. אם בעמוד התודה שלכם יש פיקסל, אל תעבירו בה תשובות שמזהות את הממלא.',
])

/** Campaign parameters Formy keeps with each response, whatever the tool and the answer to the prompt. */
export const ATTRIBUTION_TEXT = `בנפרד מכלי המדידה, Formy שומרת עם כל תגובה את פרמטרי הקמפיין ומזהי הקליק שהיו בקישור שהממלא פתח: ${CAMPAIGN_PARAMETERS.length} פרמטרים, מ-utm_source ועד מזהי הקליק של Google ‏(gclid,‏ gbraid,‏ wbraid,‏ dclid), של מטא (fbclid), של TikTok ‏(ttclid) ושל Microsoft ‏(msclkid). נשמרת הקבוצה הראשונה, וערך ארוך מ-${number(CAMPAIGN_VALUE_MAX_LENGTH)} תווים לא נשמר. הם נשמרים גם כשאין כלי מדידה וגם כשהממלא בחר ${L('forms.tracking_consent.decline')}, כי הם חלק מהקישור עצמו, ולא נשמרים בטופס במצב ${L('editor.form_settings.privacy.preset_protected_title')}.`

export const ATTRIBUTION_WHERE = Object.freeze([
  `ב${L('forms.show.nav.submissions')}: עמודות מוסתרות, שמופיעות בבחירת העמודות אחרי שהטופס קיבל אותן, כמו ${L('forms.submissions.attribution.utm_source')}, ${L('forms.submissions.attribution.utm_campaign')}, ${L('forms.submissions.attribution.gclid')} ו${L('forms.submissions.attribution.fbclid')}.`,
  'בייצוא לקובץ, כשבוחרים את העמודות האלה.',
  'ב-Webhook וב-Make, בשדה attribution, ליד התשובות.',
])

/** How to check, per tool. */
export const CHECK_ROWS = Object.freeze([
  {
    tool: 'Meta Pixel',
    how: `ב-Events Manager פותחים את Test events, מזינים את קישור הטופס ופותחים אותו משם. אחרי ${L('forms.tracking_consent.accept')} מופיע ${EVENTS.metaLoad}, ואחרי השליחה ${EVENTS.metaSubmit}. אפשר גם בתוסף הכרום Meta Ads Data Advisor (לשעבר Meta Pixel Helper).`,
  },
  {
    tool: 'Google Analytics 4',
    how: `ב-Tag Assistant ‏(tagassistant.google.com) מוסיפים את קישור הטופס ומתחברים. אחרי האישור מופיעים ${EVENTS.gaLoad} ואחרי השליחה ${EVENTS.gaSubmit}, וגם ב-DebugView. בדוח Realtime האירועים מופיעים תוך שניות; בדוחות הרגילים אירוע מפתח חדש עשוי להופיע רק אחרי עד 24 שעות.`,
  },
  {
    tool: 'Google Tag Manager',
    how: `בטופס שמוצג בדומיין משלכם: במצב Preview של הקונטיינר מזינים את קישור הטופס בדומיין. אחרי השליחה מופיע ב-dataLayer האירוע ${EVENTS.gtmSubmit} עם ${EVENT_PARAMETERS.join(' ו-')}, ורואים אילו תגים נורו.`,
  },
])

export const CHECK_NOTES = Object.freeze([
  'הבדיקה עצמה נספרת בכלי, כמו כל ביקור: היא נראית כמו ממלא שאישר.',
  'חוסם פרסומות או דפדפן שחוסם מעקב יכולים לחסום את הכלי גם אחרי אישור. בדקו בדפדפן נקי.',
])

/** Measuring a form embedded in your own site. */
export const EMBED_PARAGRAPHS = Object.freeze([
  'בטופס מוטמע, הכלי שחיברתם בהגדרות הטופס לא נטען והשאלה לא מופיעה. האתר שלכם כבר מבקש מהגולשים הסכמה בדרך שלו, ו-Formy לא רואה מה נענה שם. לכן מודדים באתר עצמו: הכלים של האתר, עם באנר ההסכמה של האתר, מקבלים את השליחה מה-SDK של Formy.',
  `קוד ההטמעה מלשונית ${L('forms.show.nav.share')} כולל את ה-SDK. מוסיפים אחריו את הקוד הבא, וב-Google Tag Manager של האתר יוצרים טריגר Custom Event בשם formy_submit ומחברים אליו את התגים. בלי Tag Manager אפשר לקרוא ל-fbq או ל-gtag באותו מקום.`,
])

export const EMBED_SNIPPET = `<script>
  var formySubmitCounted = false;
  formy.on('submit', function () {
    if (formySubmitCounted) return;
    formySubmitCounted = true;
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({ event: 'formy_submit' });
  });
</script>`

export const EMBED_NOTES = Object.freeze([
  'האירוע submit מגיע אחרי שליחה מוצלחת, עם התשובות עצמן. אל תעבירו אותן לכלי המדידה.',
  'כרגע האירוע submit מגיע פעמיים על כל שליחה, ולכן הקוד סופר רק את הראשון. בלי הבדיקה הזו כל שליחה תיספר כשתי המרות.',
  'ה-SDK מעביר לטופס את פרמטרי הקמפיין ומזהי הקליק שבכתובת של העמוד שלכם, והם נשמרים עם התגובה. ה-gclid נשאר בכתובת של עמוד הנחיתה שלכם, שבו רצים התגים של האתר, ולכן Google Ads יכולה לקשר את ההמרה לקליק כמו בכל המרה באתר.',
  'ה-SDK מודיע גם על מעבר עמוד (pageChange), וכך אפשר לבנות באתר משפך לטופס של כמה עמודים. קוד ההטמעה של החלון הקופץ לא כולל את ה-SDK.',
])

/** Counting the conversion in the ad platforms. */
export const GOOGLE_ADS_ROWS = Object.freeze([
  {
    way: 'ייבוא מ-Google Analytics',
    how: `מסמנים את ${EVENTS.gaSubmit} כאירוע מפתח, מקשרים את Google Analytics ל-Google Ads ומייבאים אותו כהמרה. לפי Google, הייבוא דורש גם תיוג אוטומטי (auto-tagging) מופעל ב-Google Ads.`,
    who: 'מחברים לטופס Google Analytics',
  },
  {
    way: 'תג המרה ב-Tag Manager',
    how: `בקונטיינר יוצרים תג Google Ads Conversion Tracking, עם ה-Conversion ID וה-Conversion Label מ-Google Ads, ומחברים אותו לטריגר Custom Event בשם ${EVENTS.gtmSubmit}.`,
    who: 'מחברים Google Tag Manager לטופס שמוצג בדומיין משלכם, וחיבור דומיין כבוי כרגע בשירות',
  },
  {
    way: 'העלאה מהטבלה',
    how: `ה-gclid של כל ממלא שהגיע ממודעה נשמר בתגובה, בעמודה ${L('forms.submissions.attribution.gclid')}. מייצאים ומעלים ל-Google Ads כהמרות אופליין. Google לא מייבאת המרה שהועלתה יותר מ-90 יום אחרי הקליק, ומסמנת את ההעלאה מקובץ כשיטה ישנה (legacy).`,
    who: 'בכל מסלול, גם בלי כלי מדידה בטופס',
  },
])

export const META_PARAGRAPHS = Object.freeze([
  `${EVENTS.metaSubmit} הוא אירוע סטנדרטי של מטא, שמוגדר אצלה כשליחת פרטים על ידי לקוח, למשל בטופס, מתוך הבנה שהעסק עשוי ליצור איתו קשר. בוחרים אותו כיעד ההמרה בקמפיין לידים, או בונים ממנו המרה מותאמת.`,
  `Formy לא שולחת אירועים מהשרת ל-Conversions API. מי שצריך אירוע מהשרת יכול לשלוח אותו בעצמו, ממערכת שמקבלת כל תגובה ב-Webhook או ב-Make, עם ה-fbclid שבשדה attribution. כדי שמטא תדע שאירוע מהשרת ו-${EVENTS.metaSubmit} מהדפדפן הם אותה המרה, שניהם צריכים אותו event_id, ולאירוע של Formy אין מזהה כזה. לכן שלחו רק אחד מהם, או תנו לאירוע מהשרת שם אחר.`,
])

/** One row per plan, read from the plan matrix the pricing page renders. */
export const PLAN_ROWS = Object.freeze(TIER_ORDER.map((tier) => {
  const { features } = TIERS[tier]
  return {
    tier,
    name: TIER_NAMES[tier],
    price: priceText(tier),
    tracking: features.analytics ? 'כלי אחד לכל טופס' : `לא כלול. בלשונית מופיע התג ${L('plan_limits.plan_labels.basic')}`,
    preset: features.protected_questionnaire ? 'זמין' : 'לא כלול',
    attribution: 'נשמרים עם כל תגובה',
  }
}))

export const PLAN_NOTE = `החיבור לכלי מדידה כלול גם בתקופת הניסיון: ${BASIC_TRIAL_DAYS} יום במסלול Basic, שחשבון חינמי שעוד לא היה לו מנוי יכול להפעיל פעם אחת אחרי שבנה טופס, בלי כרטיס אשראי. כשהמסלול יורד מתחת ל-${ANALYTICS_LOWEST_PLAN}, ההגדרה נשמרת אבל הטופס מפסיק לטעון את הכלי. אותו מסלול פותח גם את המסך ${L('forms.show.nav.analytics')} של הטופס, עם הספירה המובנית של Formy.`

export const LIMIT_ROWS = Object.freeze([
  { limit: 'כלים לכל טופס', value: 'אחד: Google Analytics 4 או Meta Pixel.\u200F Google Tag Manager רק בטופס שמוצג בדומיין משלכם, וחיבור דומיין כבוי כרגע בשירות' },
  { limit: 'מזהה הכלי', value: `Pixel: ${TRACKING_ID_FORMATS.meta_pixel.text}. Google Analytics:\u200F ${TRACKING_ID_FORMATS.google_analytics.text}. Tag Manager:\u200F ${TRACKING_ID_FORMATS.gtm.text}` },
  { limit: 'מה Formy שולחת', value: 'צפייה בעמוד כשהכלי נטען, ואירוע אחד אחרי כל שליחה שהשרת קיבל' },
  { limit: 'החלטת הממלא', value: 'נשמרת בדפדפן שלו לכל טופס בנפרד, בלי תאריך תפוגה' },
  { limit: 'איפה הכלי לא נטען', value: `בטופס מוטמע, במצב ${L('editor.form_settings.privacy.preset_protected_title')} ובקישורי חתימה` },
  { limit: 'פרמטרי קמפיין', value: `${CAMPAIGN_PARAMETERS.length} פרמטרים, עד ${number(CAMPAIGN_VALUE_MAX_LENGTH)} תווים לערך. נשמרת הקבוצה הראשונה` },
  { limit: 'מצד השרת', value: 'אין: לא Conversions API, לא Measurement Protocol ולא Tag Manager בצד שרת' },
])

/** Worked setups someone can copy. */
export const EXAMPLES = Object.freeze([
  {
    id: 'meta-campaign',
    title: 'קמפיין במטא שמוביל ישר לטופס',
    who: 'עסק שמפרסם בפייסבוק ובאינסטגרם, והמודעה מובילה לקישור של הטופס.',
    setup: `מחברים לטופס ${L('forms.stats.settings.providers.meta_pixel')} ומוסיפים לקישור שבמודעה פרמטרי utm. בקמפיין בוחרים את ${EVENTS.metaSubmit} כיעד ההמרה.`,
    result: `כל מי שאישר מדידה ושלח נספר כ-${EVENTS.metaSubmit}. ה-fbclid וה-utm של כל פנייה נשמרים בתגובה, גם של מי שלא אישר, כך שבטבלה רואים מאיזה קמפיין הגיעה כל פנייה.`,
  },
  {
    id: 'google-ads',
    title: 'Google Ads, עם Google Analytics 4',
    who: 'עסק שמודד את האתר ב-Google Analytics ומפרסם ב-Google Ads.',
    setup: `מחברים לטופס את מזהה המדידה של אותו data stream, מסמנים את ${EVENTS.gaSubmit} כאירוע מפתח ומייבאים אותו ל-Google Ads.`,
    result: `השליחות של מי שאישר נספרות כהמרות בקמפיין. ה-gclid של כל פנייה נשמר בתגובה, ואפשר להעלות ממנו המרות אופליין, למשל רק של פניות שהפכו ללקוחות.`,
  },
  {
    id: 'gtm-both',
    title: 'גם Google וגם מטא באותו טופס',
    who: 'מי שמפרסם בשתי הפלטפורמות ורוצה המרה בשתיהן, והטופס מוצג בדומיין משלו.',
    setup: `${GTM_OWN_DOMAIN}. בטופס כזה מחברים ${L('forms.stats.settings.providers.gtm')}. בקונטיינר מגדירים תג Google Analytics ותג של הפיקסל על כל עמוד, ועל הטריגר Custom Event בשם ${EVENTS.gtmSubmit} את אירוע ההמרה בכל אחד מהם, ואם צריך גם תג המרה של Google Ads.`,
    result: 'בשאלה לממלא מופיע השם Google Tag Manager, ולא הכלים שבתוך הקונטיינר. כתבו במדיניות הפרטיות שלכם אילו כלים רצים בו.',
  },
  {
    id: 'embedded',
    title: 'טופס מוטמע בדף נחיתה',
    who: 'עסק שהטופס שלו מוטמע בעמוד באתר, והקמפיין מוביל לעמוד.',
    setup: 'מטמיעים את הטופס עם הקוד מלשונית השיתוף, ומוסיפים אחריו את הקוד שמעביר את אירוע השליחה ל-dataLayer של האתר.',
    result: 'המדידה רצה באתר שלכם, לפי באנר ההסכמה של האתר. פרמטרי הקמפיין שבכתובת העמוד עוברים לטופס ונשמרים עם התגובה.',
  },
])

/** Lead-collecting templates to start from. */
export const TEMPLATE_LINKS = Object.freeze([
  {
    to: '/templates/sales-lead-capture-form-template',
    label: 'טופס לידים למכירות',
    description: 'שם, חברה, מייל, טלפון, תקציב משוער ומקור הפנייה: נקודת פתיחה לטופס שקמפיין מוביל אליו.',
  },
  {
    to: '/templates/client-inquiry-service-request-form-template',
    label: 'טופס פנייה ובקשת שירות',
    description: 'לפניות של לקוחות שמגיעים מחיפוש או ממודעה, ומחכים לשיחה חוזרת.',
  },
  {
    to: '/templates/business-event-registration-form-template',
    label: 'טופס הרשמה לאירוע עסקי',
    description: 'כשההמרה היא הרשמה לכנס, לסדנה או ליום עיון.',
  },
])

export const NOT_SUPPORTED = Object.freeze([
  'לא שולח אירועים מהשרת: אין חיבור ל-Conversions API של מטא, ל-Measurement Protocol של Google או ל-Tag Manager בצד שרת.',
  'לא נטען בטופס מוטמע, במצב שאלון מוגן או בקישורי חתימה.',
  'כלי אחד לכל טופס. אין שדה נפרד ל-Google Ads,\u200F TikTok,\u200F LinkedIn או Microsoft Ads; את אלה מגדירים בתוך Google Tag Manager, בטופס שמוצג בדומיין משלכם, וחיבור דומיין כבוי כרגע בשירות.',
  'לא טוען Google Tag Manager בעמוד הטופס ב-formy.co.il, גם כשהוא שמור בהגדרות הטופס, וגם כשמזהה GTM-\u200E הודבק בשדה של Google Analytics.',
  `אירוע ההמרה לא כולל ערך, מטבע או את התשובות, ואין אירוע לכל עמוד בטופס או להתחלת מילוי.`,
  'לא שולח אותות Consent Mode ל-Google, ולא משנה את ההגדרות האוטומטיות של הפיקסל או של Google Analytics.',
  'אין בטופס כפתור לשינוי ההחלטה של הממלא אחרי שבחר.',
  `קוד מעקב חופשי בלשונית ${L('editor.settings_modal.custom_code')} לא רץ בעמוד הטופס ב-formy.co.il. הוא רץ רק בדומיין משלכם, וחיבור דומיין כבוי כרגע בשירות.`,
])

/**
 * The legal context, from official sources only: the Knesset's record of the
 * Privacy Protection Law and of Amendment 13, and the text the Knesset passed.
 * It states what the law requires a form owner's notice to say and nothing
 * about whether a given measurement complies.
 */
export const LAW_PARAGRAPHS = Object.freeze([
  'השאלה שלפני הטעינה היא אמצעי טכני שבחרנו בו, לא ייעוץ משפטי. היא לא קובעת אם המדידה שלכם עומדת בדין, ולא מחליפה את מה שהדין מחייב אתכם כבעלי הטופס.',
  'חוק הגנת הפרטיות, התשמ״א-1981, תוקן בתיקון מס׳ 13, שפורסם בספר החוקים ב-14 באוגוסט 2024. לפי החוק המתקן, התיקון נכנס לתוקף שנה מיום פרסומו, ב-14 באוגוסט 2025.',
  'סעיף 11 לחוק מחייב לצרף הודעה לפנייה לאדם לקבל ממנו מידע אישי לשם עיבודו במאגר מידע. תיקון 13 הוסיף לפרטים שבהודעה את התוצאה של סירוב למסור את המידע, את שם בעל השליטה במאגר ודרכי ההתקשרות עימו, ואת הזכות לעיין במידע ולבקש לתקן אותו. לצידם נשארו המטרה שלשמה המידע נאסף, ולמי הוא יימסר ולאילו מטרות.',
  'ההודעה הזו היא שלכם, בטופס עצמו או במדיניות פרטיות שהטופס מקשר אליה. השאלה של Formy על כלי המדידה לא מחליפה אותה: היא שואלת רק על הכלי, ולא מסבירה מה העסק עושה עם המידע. אם מדידה בטופס דורשת הסכמה, ומה ההודעה שלכם צריכה לכלול, בדקו בהנחיות הרשות להגנת הפרטיות או עם יועץ.',
])

export const LAW_SOURCES = Object.freeze([
  {
    publisher: 'הכנסת',
    title: 'חוק הגנת הפרטיות, התשמ״א-1981, במאגר החקיקה הלאומי',
    edition: 'פרסום אחרון: 14.8.2024',
    url: 'https://main.knesset.gov.il/Activity/Legislation/Laws/Pages/LawPrimary.aspx?lawitemid=2000234',
  },
  {
    publisher: 'הכנסת',
    title: 'חוק הגנת הפרטיות (תיקון מס׳ 13), התשפ״ד-2024',
    edition: 'ספר החוקים 3287, 14.8.2024, עמ׳ 1430',
    url: 'https://main.knesset.gov.il/Activity/Legislation/Laws/Pages/LawBill.aspx?t=lawsuggestionssearch&lawitemid=2167975',
  },
  {
    publisher: 'הכנסת',
    title: 'נוסח החוק לקריאה השנייה והשלישית: תיקון סעיף 11 ותחילה',
    edition: '24.7.2024',
    url: 'https://fs.knesset.gov.il/25/law/25_ls2_4715568.pdf',
  },
  {
    publisher: 'הרשות להגנת הפרטיות',
    title: 'האתר של הרשות, עם ההנחיות שלה',
    edition: 'gov.il',
    url: 'https://www.gov.il/he/departments/the_privacy_protection_authority/govil-landing-page',
  },
])

/** Google's and Meta's own pages behind the platform facts on this page, read on the verification date. */
export const PLATFORM_SOURCES = Object.freeze([
  {
    publisher: 'Google',
    title: 'Best practices to avoid sending Personally Identifiable Information (PII)',
    url: 'https://support.google.com/analytics/answer/6366371?hl=en',
    says: 'Google Analytics אוסף את כתובת העמוד ואת הכותרת שלו, וגם הנתיב וגם הפרמטרים בכתובת חייבים להיות בלי מידע מזהה אישי.',
  },
  {
    publisher: 'Google',
    title: 'Redact data in event parameters',
    url: 'https://support.google.com/analytics/answer/13544947?hl=en',
    says: 'ההסתרה מוגדרת ב-data stream, ופועלת בדפדפן לפני שהמידע נשלח. הסתרת מיילים מופעלת מראש בנכס חדש, על בסיס מאמץ בלבד.',
  },
  {
    publisher: 'Google',
    title: 'Enhanced measurement events',
    url: 'https://support.google.com/analytics/answer/9216061?hl=en',
    says: 'האירועים האוטומטיים מוגדרים לכל data stream, וביניהם form_start ו-form_submit של Form interactions.',
  },
  {
    publisher: 'Google',
    title: 'Import Google Analytics conversions into Google Ads',
    url: 'https://support.google.com/google-ads/answer/2375435?hl=en',
    says: 'כדי לייבא אירוע כהמרה צריך לסמן אותו כאירוע מפתח, לקשר את החשבונות ולהפעיל תיוג אוטומטי.',
  },
  {
    publisher: 'Google',
    title: 'Best practices for importing offline conversions',
    url: 'https://support.google.com/google-ads/answer/15081888?hl=en',
    says: 'המרה אופליין שהועלתה יותר מ-90 יום אחרי הקליק לא מיובאת.',
  },
  {
    publisher: 'מטא',
    title: 'About standard events',
    url: 'https://www.facebook.com/business/help/402791146561655',
    says: 'Lead מוגדר כשליחת פרטים על ידי לקוח, למשל בטופס, מתוך הבנה שהעסק עשוי ליצור איתו קשר.',
  },
  {
    publisher: 'מטא',
    title: 'Meta Pixel: Automatic Configuration',
    url: 'https://developers.facebook.com/documentation/meta-pixel/advanced',
    says: 'הפיקסל שולח לחיצות על כפתורים ונתוני עמוד, אלא אם מוסיפים לקוד הבסיס הוראה שמכבה את זה.',
  },
  {
    publisher: 'מטא',
    title: 'About advanced matching for web',
    url: 'https://www.facebook.com/business/help/611774685654668',
    says: 'בהתאמה מתקדמת אוטומטית הפיקסל מחפש בעמוד שדות כמו שם ומייל, והמידע מגובב בדפדפן.',
  },
  {
    publisher: 'מטא',
    title: 'Meta Business Tools Terms',
    url: 'https://www.facebook.com/legal/businesstech',
    says: 'מחייבים הודעה ברורה בכל עמוד שבו הפיקסל פועל, ואוסרים לשלוח מידע על ילדים מתחת לגיל 13, מידע רפואי, פיננסי ורגיש.',
  },
  {
    publisher: 'מטא',
    title: 'Deduplicate Pixel and Server Events',
    url: 'https://developers.facebook.com/documentation/ads-commerce/conversions-api/deduplicate-pixel-and-server-events',
    says: 'אירוע מהדפדפן ואירוע מהשרת נחשבים לאותה המרה כשיש להם אותו שם ואותו event_id.',
  },
])

/**
 * Other tools, from their own documentation and price lists, read on the
 * verification date. Each row says only what the vendor's pages state;
 * "לא מתואר" means the page cited does not describe it, not that the tool
 * lacks it.
 */
export const COMPARISON_READ_AT = SOURCES_READ_AT
export const COMPARISON_NOTE = `כל שורה אומרת רק מה שכתוב בתיעוד ובמחירון של הכלי עצמו, כפי שנקראו ב-${SOURCES_READ_LABEL}. ״לא מתואר״ פירושו שהדף שמצוטט לא מתאר את זה, ולא בהכרח שהכלי לא יודע לעשות את זה.`

export const COMPARISON_ROWS = Object.freeze([
  {
    tool: 'Formy',
    tools: 'Google Analytics 4 או Meta Pixel, כלי אחד לטופס; Google Tag Manager רק בדומיין משלכם, וחיבור דומיין כבוי כרגע בשירות',
    events: `${EVENTS.metaSubmit} במטא; ${EVENTS.gaSubmit} ב-Google Analytics וב-Tag Manager`,
    consent: 'שאלה לממלא לפני שהכלי נטען, בכל טופס',
    embed: 'הכלי לא נטען; מודדים באתר עם אירוע השליחה של ה-SDK',
    plan: `${ANALYTICS_LOWEST_PLAN} ומעלה`,
    sources: [],
  },
  {
    tool: 'Jotform',
    tools: 'ווידג׳ט Facebook Pixel, ווידג׳ט Google Analytics, ואינטגרציה ל-Google Analytics 4',
    events: 'בווידג׳ט הפיקסל בוחרים אילו אירועים סטנדרטיים של מטא לשלוח. במדריך ל-Google Analytics, אירוע generate_lead דרך Tag Manager באתר',
    consent: 'לא מתוארת בדפים שצוטטו',
    embed: 'מדריך ה-Google Analytics עובד רק בטופס שהוטמע כקוד מקור',
    plan: 'ווידג׳טים כלולים גם במסלול החינמי Starter',
    sources: [
      { label: 'Jotform: מעקב שליחות עם Facebook Pixel', url: 'https://www.jotform.com/help/1072-how-to-track-form-submissions-with-facebook-pixel/' },
      { label: 'Jotform: מעקב שליחות עם Google Analytics', url: 'https://www.jotform.com/help/1076-how-to-track-online-form-submissions-using-google-analytics/' },
      { label: 'Jotform: מחירון', url: 'https://www.jotform.com/pricing/' },
    ],
  },
  {
    tool: 'Typeform',
    tools: 'Google Analytics, ‏Facebook Pixel ו-Google Tag Manager, בלוח Connect',
    events: 'אירועים בשמות משלה: TypeformSubmit, ‏TypeformQuestionPassed ב-Google Analytics ו-TypeformFirstInteraction בפיקסל',
    consent: 'באנר עוגיות אופציונלי, שחוסם את עוגיות המעקב עד שהממלא מאשר',
    embed: 'בהטמעה הטופס שולח הודעה לעמוד העוטף; יש אפשרות לשתף את Google Analytics של העמוד',
    plan: 'Business ומעלה (הפיקסל גם במסלולי Growth). לפי Typeform, הפיקסל לא תומך ב-Conversions API',
    sources: [
      { label: 'Typeform: Google Analytics', url: 'https://help.typeform.com/hc/en-us/articles/360029251312' },
      { label: 'Typeform: Facebook Pixel, שאלות ומגבלות', url: 'https://help.typeform.com/hc/en-us/articles/10583590511124' },
      { label: 'Typeform: Google Tag Manager', url: 'https://help.typeform.com/hc/en-us/articles/360029583611' },
      { label: 'Typeform: הסכמה לעוגיות', url: 'https://help.typeform.com/hc/en-us/articles/6389226218132' },
    ],
  },
  {
    tool: 'Tally',
    tools: 'Google Analytics 4 ו-Meta Pixel בלשונית Integrations; Tag Manager דרך הזרקת קוד בדומיין מותאם',
    events: 'Tally.FormPageView לכל עמוד ו-Tally.FormSubmitted בשליחה',
    consent: 'באנר הסכמה שתומך ב-Google Consent Mode v2',
    embed: 'האפשרות Track form events שולחת את האירועים ל-GTM או לפיקסל של האתר',
    plan: 'Tally Pro',
    sources: [
      { label: 'Tally: Google Analytics', url: 'https://tally.so/help/google-analytics-integration' },
      { label: 'Tally: Meta Pixel', url: 'https://tally.so/help/facebook-pixel-integration' },
      { label: 'Tally: מעקב אירועים בהטמעה', url: 'https://tally.so/help/track-form-events-with-google-tag-manager-or-meta-pixel' },
    ],
  },
  {
    tool: 'Fillout',
    tools: 'Meta Pixel; ‏Google Tag Manager אחרי חיבור דומיין מותאם; Google Ads בתוסף בתשלום',
    events: 'Fillout.FormPageViewed ו-Fillout.FormSubmitted בפיקסל. ב-Google Ads, העלאת gclid מהשליחות',
    consent: 'באנר עוגיות שמפעילים בהגדרות הטופס',
    embed: 'לא מתואר בדף הפיקסל',
    plan: 'Meta Pixel במסלולי Business ו-Enterprise. Google Ads בתוסף Conversion Kit בתשלום נפרד',
    sources: [
      { label: 'Fillout: Meta Pixel', url: 'https://www.fillout.com/help/meta-pixel' },
      { label: 'Fillout: Google Tag Manager', url: 'https://www.fillout.com/help/google-tag-manager' },
      { label: 'Fillout: המרות ב-Google Ads', url: 'https://www.fillout.com/help/google-ads-conversions' },
    ],
  },
  {
    tool: 'Google Forms',
    tools: 'לא מתואר בעזרה של Google Forms',
    events: 'לא מתואר',
    consent: 'לא מתואר',
    embed: 'לא מתואר',
    plan: 'לא רלוונטי',
    sources: [
      { label: 'עזרה של Google Forms', url: 'https://support.google.com/docs/topic/9055404' },
    ],
  },
])

/** A difference worth stating once, under the comparison table. */
export const COMPARISON_SUMMARY = `ההבדל העיקרי בשמות האירועים: Typeform,‏ Tally ו-Fillout שולחים אירועים בשמות משלהם, שצריך להפוך להמרה מותאמת. Formy שולחת את ${EVENTS.metaSubmit}, האירוע הסטנדרטי של מטא לליד. ההבדל השני הוא ההסכמה: ב-Formy השאלה לממלא היא חלק מהחיבור עצמו, ולא הגדרה נפרדת שצריך לזכור להפעיל.`

export const FAQ_ITEMS = Object.freeze([
  {
    question: 'איך מוסיפים פיקסל של פייסבוק לטופס?',
    answer: `בעורך לוחצים ${L('editor.settings_button')}, עוברים ללשונית ${L('editor.settings_modal.analytics')}, בוחרים ${L('forms.stats.settings.providers.meta_pixel')} ומדביקים את מזהה הפיקסל מ-Events Manager. זה זמין מ-${ANALYTICS_LOWEST_PLAN}. הפיקסל נטען רק אחרי שהממלא לוחץ ${L('forms.tracking_consent.accept')}.`,
  },
  {
    question: 'איזה אירוע הפיקסל מקבל כשממלאים את הטופס?',
    answer: `${EVENTS.metaLoad} כשהפיקסל נטען, אחרי האישור, ו-${EVENTS.metaSubmit} אחרי שהשרת שמר את השליחה. ה-${EVENTS.metaSubmit} נשלח בלי ערך, בלי מטבע ובלי התשובות. חיבור הפיקסל לטופס זמין מ-${ANALYTICS_LOWEST_PLAN}.`,
  },
  {
    question: 'איך מחברים Google Analytics 4 לטופס ומודדים שליחה כהמרה?',
    answer: `מדביקים בלשונית ${L('editor.settings_modal.analytics')} את מזהה המדידה (G-\u200E). החיבור זמין מ-${ANALYTICS_LOWEST_PLAN}. אחרי כל שליחה Google Analytics מקבל ${EVENTS.gaSubmit} עם ${EVENT_PARAMETERS.join(' ו-')}. מסמנים אותו כאירוע מפתח, ובדוחות הרגילים הוא עשוי להופיע רק אחרי עד 24 שעות.`,
  },
  {
    question: 'אפשר לחבר לאותו טופס גם Google Analytics וגם פיקסל?',
    answer: `לא בכתובת של Formy: לכל טופס כלי אחד. בטופס שמוצג בדומיין משלכם בוחרים Google Tag Manager ומגדירים בקונטיינר גם את Google Analytics וגם את הפיקסל, על אותו אירוע השליחה, אבל חיבור דומיין כבוי כרגע בשירות. החיבור לכלי מדידה זמין מ-${ANALYTICS_LOWEST_PLAN}.`,
  },
  {
    question: 'למה בכלי יש פחות המרות מתגובות ב-Formy?',
    answer: 'כי הכלי נטען רק אצל מי שאישר מדידה, ולא נטען בכלל בטופס מוטמע או במצב שאלון מוגן. גם חוסמי פרסומות, והפניה לכתובת אחרת אחרי השליחה, מורידים את המספר. ההפרש הוא ההסכמה שעובדת, לא תקלה.',
  },
  {
    question: 'האם הממלא חייב לאשר מדידה כדי לשלוח את הטופס?',
    answer: `לא. מי שבוחר ${L('forms.tracking_consent.decline')}, או לא עונה בכלל, ממלא ושולח כרגיל. אצלו הכלי לא נטען ושום אירוע לא נשלח.`,
  },
  {
    question: 'זה עובד בטופס שמוטמע באתר שלי?',
    answer: 'הכלי שחיברתם בהגדרות הטופס לא נטען בטופס מוטמע. מודדים באתר עצמו: מאזינים לאירוע השליחה של ה-SDK, שכלול בקוד ההטמעה, ומעבירים אותו לכלים של האתר. פרמטרי הקמפיין שבכתובת העמוד נשמרים עם התגובה.',
  },
  {
    question: 'אפשר לספור שליחה של טופס כהמרה ב-Google Ads?',
    answer: `כן: במסלול ${ANALYTICS_LOWEST_PLAN} ומעלה מייבאים את ${EVENTS.gaSubmit} מ-Google Analytics. בטופס שמוצג בדומיין משלכם אפשר גם להגדיר תג המרה ב-Tag Manager על אותו אירוע, אבל חיבור דומיין כבוי כרגע בשירות. בנוסף, בכל המסלולים ה-gclid של כל פנייה נשמר בתגובה, ואפשר להעלות ממנו המרות אופליין עד 90 יום אחרי הקליק.`,
  },
  {
    question: 'יש Conversions API או מדידה מצד השרת?',
    answer: 'לא. האירועים יוצאים רק מהדפדפן של הממלא, אחרי האישור. Webhook או Make מקבלים כל תגובה עם פרמטרי הקמפיין, ומשם אפשר לשלוח אירוע מהשרת בעצמכם. כדי שמטא לא תספור את אותו ליד פעמיים, שלחו רק אחד מהם, או תנו לאירוע מהשרת שם אחר.',
  },
  {
    question: 'מה עוד הכלי מקבל מלבד אירוע ההמרה?',
    answer: 'את מה שכל כלי כזה מקבל באתר: כתובת העמוד עם כל מה שכתוב בקישור, פרטי דפדפן ועוגיות משלו. הפיקסל של מטא עשוי לשלוח גם לחיצות, ופרטים מהשדות אחרי גיבוב אם הפעלתם התאמה מתקדמת אוטומטית. לכן אל תשימו פרטים מזהים בקישור של טופס שיש בו כלי מדידה.',
  },
  {
    question: 'איך בודקים שהפיקסל או Google Analytics מקבלים את האירועים?',
    answer: `בטופס שמחובר אליו כלי מדידה (מ-${ANALYTICS_LOWEST_PLAN}), פותחים את קישור הטופס דרך Test events של מטא, או דרך Tag Assistant של Google, מאשרים מדידה ושולחים תשובת ניסיון. אמורים להופיע צפייה בעמוד ואחריה Lead או form_submit.`,
  },
  {
    question: 'באיזה מסלול אפשר לחבר כלי מדידה לטופס?',
    answer: `במסלולי ${ANALYTICS_TIERS_PHRASE}, וגם בתקופת הניסיון של ${BASIC_TRIAL_DAYS} יום. במסלולי Free ו-Lite אין חיבור לכלי מדידה. פרמטרי הקמפיין נשמרים עם התגובות בכל המסלולים.`,
  },
  {
    question: 'האם Formy דואגת שהמדידה בטופס תעמוד בחוק הגנת הפרטיות?',
    answer: 'לא. השאלה לממלא היא אמצעי טכני, לא ייעוץ משפטי. ההודעה שהחוק מחייב בפנייה לקבלת מידע אישי היא של בעל הטופס, ותיקון 13 לחוק נכנס לתוקף ב-14 באוגוסט 2025.',
  },
  {
    question: 'אפשר להדביק קוד מעקב משלי בטופס?',
    answer: `לא בעמוד הטופס ב-formy.co.il. קוד בלשונית ${L('editor.settings_modal.custom_code')} רץ רק בדומיין משלכם, וחיבור דומיין כבוי כרגע בשירות. גם Google Tag Manager, שבו מגדירים כלים נוספים, נטען רק שם. בכתובת של Formy מחברים Google Analytics 4 או Meta Pixel (מ-${ANALYTICS_LOWEST_PLAN}).`,
  },
])

/** The FAQ as the FAQPage JSON-LD gives it, without the bidi marks the visible answers carry. */
export const FAQ_ITEMS_FOR_SCHEMA = Object.freeze(FAQ_ITEMS.map((item) => Object.freeze({
  ...item,
  question: withoutBidiMarks(item.question),
  answer: withoutBidiMarks(item.answer),
})))

/** "Further reading" links at the end of the page. Each owns the job it names. */
export const RELATED_LINKS = Object.freeze([
  { to: '/features/form-analytics', label: 'אנליטיקה לטפסים: הספירה המובנית של Formy' },
  { to: '/features/embed-forms', label: 'הטמעת טופס באתר' },
  { to: '/features/prefilled-links', label: 'קישור עם מילוי מראש' },
  { to: '/features/webhooks', label: 'Webhook לכל תגובה' },
  { to: '/features/privacy-compliance', label: 'פרטיות בטפסים' },
  { to: '/solutions/lead-generation-forms', label: 'טופס לידים בעברית' },
  { to: '/integrations', label: 'כל החיבורים של Formy' },
])
