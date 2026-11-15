/**
 * @fileoverview /features/barcode-scanner-field: scanning a barcode or a QR
 * code into a form field with the phone's camera. Which codes the field
 * reads, how to add it, what a respondent sees in each state, what the camera
 * needs, what is saved, four real workflows, and what the field does not do.
 *
 * The field is the editor block ״קורא ברקוד״ (client/data/blocks_types.json
 * `barcode`; ״קורא קוד QR״ is the same field with only the QR decoder). It is
 * rendered by client/components/forms/heavy/BarcodeInput.vue and
 * components/CameraUpload.vue, which decode in the browser with
 * @zxing/library (BrowserMultiFormatReader). Its capability-manifest entry
 * (api/resources/data/capability-manifest.json) and its /features directory
 * row (data/seo/capability-directory.js) are both `barcode-scanner`.
 *
 * Plan gates (api/config/plans.php and the live plan matrix on 2026-10-17):
 * none for the field itself, which blocks_types.json gives no
 * `required_feature` and no plan rule mentions. It counts toward
 * `fields_per_form` (30 on Free). Updating an existing response by the scanned
 * code (`database_fields_update`) and file upload are Lite and above.
 *
 * Verified on 2026-10-17 on a local stack of the same code production runs
 * (feature-flags `version` 22b720cfb; no barcode file differs), in Chromium at
 * 390×844 with a phone user agent and a simulated camera showing generated
 * barcodes: every format in VERIFIED_SCANS, the permission refusal, offline
 * scanning, the embed check, the URL prefill, the re-fill loop, the update by
 * code, and the XLSX cell type. The run and its results are in the brief.
 *
 * Every number, plan, label and limit the page states lives in this file, and
 * test/unit/barcode-scanner-field-page.test.ts pins each one to what makes it
 * true: the decoders to FieldOptions.vue and CameraUpload.vue, the states to
 * the components that render them, every quoted label to he.json or
 * blocks_types.json, the plans to the plan matrix, the embed snippets to the
 * files that write them, the templates to their content files.
 *
 * Brief and claims ledger: docs/seo/briefs/features/barcode-scanner-field.md.
 * Author: Tomer Gal (CTO). Approval: approved by Tomer Gal (CTO) — standing
 * approval, 2026-10-16.
 */

import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix.js'

export const BARCODE_SCANNER_FIELD_PATH = '/features/barcode-scanner-field'

/**
 * The capabilities whose state the page's claims depend on (page provenance):
 * the field's /features directory row, and every neighbour the page states a
 * fact about, including the embed it says does not scan.
 */
export const BARCODE_SCANNER_FIELD_CAPABILITIES = Object.freeze([
  'barcode-scanner',
  'form-styles-and-pages',
  'qr-code',
  'share-link',
  'embed-form',
  'url-prefill',
  'conditional-logic',
  'responses-view',
  'responses-export',
  'response-pdf',
  'google-sheets',
  'update-existing-record',
  'repeatable-group',
  'file-upload',
  'signature-field',
  'signed-documents-meter',
  'templates',
])

/** First published, and the day every fact below was last checked against production. */
export const BARCODE_SCANNER_FIELD_PUBLISHED_AT = '2026-10-17'
export const BARCODE_SCANNER_FIELD_VERIFIED_AT = '2026-10-17'
export const BARCODE_SCANNER_FIELD_VERIFIED_LABEL = '17 באוקטובר 2026'

/** The deployed version the facts were read from (`/api/content/feature-flags` `version`). */
export const PRODUCTION_VERSION_CHECKED = '22b720cfb'

/** The decoding library and the version the product pins (client/package.json). */
export const DECODER_LIBRARY = Object.freeze({ name: '@zxing/library', range: '^0.21.3' })

/**
 * Interface labels the page quotes, keyed by their i18n path. The page writes
 * them through this map so a label is spelled one way, and the test compares
 * each with client/i18n/lang/he.json.
 */
export const UI_LABELS = Object.freeze({
  'editor.field_panel.add_field': 'הוספת שדה',
  'editor.field_panel.input_fields': 'שדות קלט',
  'editor.field_panel.advanced_validation': 'אימות מותאם',
  'editor.field_options.barcode_reader': 'קורא ברקוד',
  'editor.field_options.decoders': 'מפענחים',
  'editor.field_options.decoders_help': 'בחרו באילו מפענחים להשתמש',
  'editor.field_options.decoder_qr': 'קוד QR',
  'editor.field_options.decoder_ean13': 'EAN-13 (מספר פריט אירופי)',
  'editor.field_options.decoder_ean8': 'EAN-8 (מספר פריט אירופי)',
  'editor.field_options.decoder_upca': 'UPC-A (קוד פריט אוניברסלי)',
  'editor.field_options.decoder_upce': 'UPC-E (קוד פריט אוניברסלי)',
  'editor.field_options.decoder_code128': 'קוד 128',
  'editor.field_options.decoder_code39': 'קוד 39',
  'editor.field_state.label': 'מצב השדה',
  'editor.field_state.required': 'חובה',
  'forms.barcodeInput.clickToOpenCamera': 'פתיחת מצלמה',
  'forms.barcodeInput.valueLabel': 'קוד שנסרק',
  'forms.barcodeInput.clearValue': 'מחיקת הקוד',
  'forms.cameraUpload.closeCamera': 'סגירת המצלמה',
  'forms.cameraUpload.switchCamera': 'מעבר בין המצלמה הקדמית לאחורית',
  'forms.cameraUpload.allowCameraPermission': 'אישור גישה למצלמה',
  'forms.cameraUpload.allowCameraPermissionDescription': 'כדי לצלם, צריך לאשר גישה למצלמה. פתחו את הגדרות הדפדפן ואפשרו הרשאה לעמוד הזה.',
  'forms.cameraUpload.tryAgain': 'נסו שוב',
  'forms.cameraUpload.gotIt': 'הבנתי',
  'forms.cameraUpload.cameraDeviceError': 'שגיאת מצלמה',
  'forms.cameraUpload.cameraDeviceErrorDescription': 'לא הצלחנו להפעיל את המצלמה.',
  'forms.cameraUpload.goBack': 'חזרה',
  'forms.send_connection_error': 'לא קיבלנו אישור שהטופס נשלח. בדקו את החיבור לאינטרנט ולחצו שוב על שליחה. אם הטופס כבר הגיע, הוא לא יישלח פעמיים.',
  'forms.show.nav.share': 'שיתוף',
  'forms.share.url_prefill.cta': 'מילוי מראש ב-URL',
  'editor.settings_button': 'הגדרות',
  'editor.settings_modal.submission': 'שליחה ותגובות',
  'editor.form_settings.submission.re_fillable': 'טופס לשליחה חוזרת',
  'editor.form_settings.submission.re_fill_button_text': 'טקסט כפתור שליחה נוספת',
  'editor.form_settings.submission.action_update': 'עדכון רשומה קיימת',
  'editor.form_settings.submission.properties_to_check': 'שדות לבדיקה בעדכון',
  'form_logic.comparators.equals': 'שווה ל',
  'form_logic.comparators.starts_with': 'מתחיל ב',
  'form_logic.comparators.is_not_empty': 'לא ריק',
  'form_logic.comparators.does_not_exist_in_submissions': 'לא קיים בתגובות',
  'forms.create.wizard.classic_name': 'רציף',
  'forms.create.wizard.focused_name': 'שלב-אחר-שלב',
})

/** The two editor blocks, as client/data/blocks_types.json names them. */
export const BLOCKS = Object.freeze({
  barcode: Object.freeze({ title: 'קורא ברקוד', defaultName: 'סריקת ברקוד' }),
  qrcode: Object.freeze({ title: 'קורא קוד QR', defaultName: 'סריקת קוד QR' }),
})

/**
 * The decoder options the field settings offer (FieldOptions.vue
 * `barcodeDecodersOptions`), the format CameraUpload.vue maps each to, and
 * whether the 2026-10-17 run read it. A new field starts with QR, EAN-13 and
 * EAN-8 (blocks_types.json `default_values.decoders`).
 */
export const DECODERS = Object.freeze([
  Object.freeze({ value: 'qr_reader', labelKey: 'editor.field_options.decoder_qr', name: 'QR', format: 'QR_CODE', reads: true }),
  Object.freeze({ value: 'ean_reader', labelKey: 'editor.field_options.decoder_ean13', name: 'EAN-13', format: 'EAN_13', reads: true }),
  Object.freeze({ value: 'ean_8_reader', labelKey: 'editor.field_options.decoder_ean8', name: 'EAN-8', format: 'EAN_8', reads: true }),
  Object.freeze({ value: 'upc_reader', labelKey: 'editor.field_options.decoder_upca', name: 'UPC-A', format: 'UPC_A', reads: true }),
  Object.freeze({ value: 'upc_e_reader', labelKey: 'editor.field_options.decoder_upce', name: 'UPC-E', format: 'UPC_E', reads: false }),
  Object.freeze({ value: 'code_128_reader', labelKey: 'editor.field_options.decoder_code128', name: 'Code 128', format: 'CODE_128', reads: true }),
  Object.freeze({ value: 'code_39_reader', labelKey: 'editor.field_options.decoder_code39', name: 'Code 39', format: 'CODE_39', reads: true }),
])
export const DEFAULT_DECODERS = Object.freeze(['qr_reader', 'ean_reader', 'ean_8_reader'])
export const READ_FORMAT_NAMES = Object.freeze(DECODERS.filter((decoder) => decoder.reads).map((decoder) => decoder.name))

/**
 * The 2026-10-17 run on the local stack: each code was shown to Chromium's
 * simulated camera as a generated image, and `value` is what the field held
 * afterwards (null: nothing was read within 12 seconds). Synthetic codes.
 */
export const VERIFIED_SCANS = Object.freeze([
  Object.freeze({ format: 'QR', decoders: ['qr_reader'], code: 'LAPTOP-0042', value: 'LAPTOP-0042' }),
  Object.freeze({ format: 'EAN-13', decoders: ['ean_reader'], code: '7290000012346', value: '7290000012346' }),
  Object.freeze({ format: 'EAN-8', decoders: ['ean_8_reader'], code: '72901236', value: '72901236' }),
  Object.freeze({ format: 'UPC-A', decoders: ['upc_reader'], code: '036000291452', value: '036000291452' }),
  Object.freeze({ format: 'UPC-A', decoders: [...DEFAULT_DECODERS], code: '036000291452', value: '0036000291452' }),
  Object.freeze({ format: 'Code 128', decoders: ['code_128_reader'], code: 'ASSET-0042', value: 'ASSET-0042' }),
  Object.freeze({ format: 'Code 39', decoders: ['code_39_reader'], code: 'TOOL-0042', value: 'TOOL-0042' }),
  Object.freeze({ format: 'UPC-E', decoders: ['upc_e_reader'], code: '01234565', value: null }),
  Object.freeze({ format: 'UPC-E', decoders: ['upc_e_reader'], code: '04252614', value: null }),
  Object.freeze({ format: 'EAN-13', decoders: ['qr_reader'], code: '7290000012346', value: null }),
])

/** How the run was made, as the brief records it. */
export const VERIFICATION_RUN = Object.freeze({
  date: BARCODE_SCANNER_FIELD_VERIFIED_AT,
  browser: 'Chromium',
  phoneViewport: '390x844',
  desktopViewport: '1440x900',
  secondsToRead: 1,
})

const L = (key) => {
  const label = UI_LABELS[key]
  if (!label) throw new Error(`Unknown interface label ${key}`)
  return `״${label}״`
}

const B = (block) => `״${BLOCKS[block].title}״`

const number = (value) => new Intl.NumberFormat('he-IL').format(value)

const TIER_NAMES = Object.freeze({ free: 'Free', lite: 'Lite', basic: 'Basic', pro: 'Pro', enterprise: 'Unlimited (ללא הגבלה)' })
const tiers = FALLBACK_PLAN_MATRIX.tier_order
const feature = (tier, key) => FALLBACK_PLAN_MATRIX.tiers[tier].features[key] === true
const limit = (tier, key) => FALLBACK_PLAN_MATRIX.tiers[tier].limits[key]
const lowestTierWith = (key) => tiers.find((tier) => feature(tier, key))

/** Plan features and limits the page names, as api/config/plans.php keys them. */
export const PLAN_FEATURES = Object.freeze({
  updateExisting: 'database_fields_update',
  fileUpload: 'file_upload',
})
export const UPDATE_EXISTING_TIER = lowestTierWith(PLAN_FEATURES.updateExisting)
export const FILE_UPLOAD_TIER = lowestTierWith(PLAN_FEATURES.fileUpload)
export const FREE_FIELDS_PER_FORM = limit('free', 'fields_per_form')
export const FREE_SIGNED_DOCUMENTS = limit('free', 'signed_submissions_limit')
const updatePlan = TIER_NAMES[UPDATE_EXISTING_TIER]
const uploadPlan = TIER_NAMES[FILE_UPLOAD_TIER]

const fieldsText = (tier) => {
  const value = limit(tier, 'fields_per_form')
  return value === null || value === undefined ? 'ללא הגבלה' : `עד ${number(value)}`
}
const signedText = (tier) => {
  const value = limit(tier, 'signed_submissions_limit')
  return value === null || value === undefined ? 'ללא הגבלה' : number(value)
}

/** One row per plan, read from the plan matrix the pricing page renders. */
export const PLAN_ROWS = Object.freeze(tiers.map((tier) => ({
  tier,
  name: TIER_NAMES[tier],
  field: 'כלול',
  fields: fieldsText(tier),
  updateExisting: feature(tier, PLAN_FEATURES.updateExisting) ? 'כלול' : 'לא כלול',
  upload: feature(tier, PLAN_FEATURES.fileUpload) ? 'כלול' : 'לא כלול',
  signed: signedText(tier),
})))

/** The asset-number field of the equipment handover template, which has no scan field. */
export const HANDOVER_ASSET_FIELD = 'מספר נכס פנימי'

/** The template the page's screenshots and examples come from. */
export const WAREHOUSE_TEMPLATE = Object.freeze({
  slug: 'warehouse-inventory-check-in-form-template',
  name: 'תבנית לטופס קליטת מלאי במחסן',
  formTitle: 'טופס קליטת מלאי',
  field: 'סריקת ברקוד המוצר',
  help: 'השתמשו בשדה כדי לסרוק את ברקוד המוצר.',
  nextField: 'שם המוצר',
  decoders: Object.freeze(['ean_reader', 'ean_8_reader']),
  submit: 'שמירת הקליטה',
  refill: 'קליטת פריט נוסף',
})

export const PAGE = Object.freeze({
  title: 'סריקת ברקוד בטופס: קורא ברקוד ו-QR במצלמת הטלפון',
  description: 'בשדה ״קורא ברקוד״ של Formy, מי שממלא את הטופס פותח את מצלמת הטלפון וסורק ברקוד או קוד QR ישר לשדה, בלי אפליקציה. EAN-13, ‏UPC-A, ‏Code 128 ועוד, בכל המסלולים.',
  eyebrow: 'יכולות Formy · שדות בטופס',
  heading: 'סריקת ברקוד בטופס: המצלמה של הטלפון קוראת את הקוד ישר לשדה',
  breadcrumb: 'סריקת ברקוד בטופס',
  answer: `ב-Formy מוסיפים לטופס שדה ${B('barcode')}. מי שממלא את הטופס בטלפון לוחץ ${L('forms.barcodeInput.clickToOpenCamera')}, מכוון את המצלמה לברקוד או לקוד QR, והקוד נכתב בשדה בלי אפליקציה ובלי הקלדה. הוא נשמר בתגובה כמו כל תשובה: בטבלת התגובות, בייצוא לאקסל ובגיליון של Google Sheets.`,
  statement: `נכון ל-${BARCODE_SCANNER_FIELD_VERIFIED_LABEL}, השדה זמין בכל המסלולים של Formy (פורמי), כולל Free, וקורא QR, ‏EAN-13, ‏EAN-8, ‏UPC-A, ‏Code 128 ו-Code 39, לפי מה שמסמנים בהגדרות השדה. המצלמה נפתחת בקישור הטופס, שמוגש ב-HTTPS, אחרי שמי שממלא מאשר לדפדפן גישה אליה, ולא בטופס שמוטמע באתר בקוד ההטמעה של Formy. הפענוח נעשה בדפדפן עצמו: אחרי ששדה הסריקה מוצג על המסך, הסריקה עובדת גם בלי רשת, אבל כדי לשלוח צריך חיבור.`,
})

/** The short facts beside the opening answer. */
export const QUICK_FACTS = Object.freeze([
  { term: 'איפה מוסיפים', detail: `בעורך: ${L('editor.field_panel.add_field')}, בחלק ${L('editor.field_panel.input_fields')}: ${B('barcode')}, או ${B('qrcode')} לקוד QR בלבד` },
  { term: 'אילו קודים', detail: `QR, ‏EAN-13, ‏EAN-8, ‏UPC-A, ‏Code 128, ‏Code 39. בוחרים ב${L('editor.field_options.decoders')}` },
  { term: 'מה צריך', detail: 'קישור הטופס, מצלמה, ואישור גישה למצלמה בדפדפן. בלי אפליקציה' },
  { term: 'טלפון ומחשב', detail: 'בטלפון נפתחת קודם המצלמה האחורית. במחשב, מצלמת הרשת' },
  { term: 'בלי רשת', detail: 'אחרי ששדה הסריקה מוצג, הסריקה עובדת. השליחה צריכה חיבור' },
  { term: 'מה נשמר', detail: 'הקוד, כטקסט. התמונה מהמצלמה לא נשמרת ולא נשלחת' },
  { term: 'מסלול', detail: `כל המסלולים, כולל Free (שם עד ${number(FREE_FIELDS_PER_FORM)} שדות בטופס)` },
])

export const SECTION_NAV = Object.freeze([
  { id: 'what', label: 'מה השדה עושה' },
  { id: 'formats', label: 'אילו ברקודים' },
  { id: 'howto', label: 'איך מוסיפים' },
  { id: 'respondent', label: 'מה רואה מי שסורק' },
  { id: 'camera', label: 'מצלמה, HTTPS והטמעה' },
  { id: 'data', label: 'מה נשמר' },
  { id: 'uses', label: 'דוגמאות' },
  { id: 'templates', label: 'תבניות' },
  { id: 'limits', label: 'מגבלות ומסלולים' },
  { id: 'not', label: 'מה זה לא עושה' },
  { id: 'compare', label: 'בכלים אחרים' },
  { id: 'faq', label: 'שאלות נפוצות' },
])

export const WHAT_INTRO = `שדה הסריקה הוא שאלה בטופס שהתשובה עליה היא קוד: מספר מוצר מהאריזה, מספר נכס ממדבקה על מחשב, או הטקסט שבקוד QR. במקום להקליד שלוש־עשרה ספרות, מי שממלא מצלם, ו-Formy כותבת בשדה את מה שקראה. בכל לחיצה נקרא קוד אחד, והמצלמה נסגרת ברגע שהוא נקרא.`

/** Two jobs that both say "QR": the page's boundary with /features/qr-code-forms. */
export const QR_JOBS = Object.freeze([
  {
    job: 'סריקה לתוך שדה בטופס (העמוד הזה)',
    who: 'מי שממלא את הטופס',
    what: 'הטופס כבר פתוח, ומצלמת הטלפון קוראת קוד שנכנס לשדה: מספר מוצר, מספר נכס או קוד מכרטיס',
    where: `שדה ${B('barcode')} או ${B('qrcode')} בעורך`,
  },
  {
    job: 'קוד QR שפותח את הטופס',
    who: 'מי שעובר ליד שלט או מדבקה',
    what: 'סורקים במצלמה הרגילה של הטלפון, והקישור לטופס נפתח בדפדפן',
    where: `לשונית ${L('forms.show.nav.share')} של הטופס`,
  },
])

/** One row per format the page names: how to recognise it, and what the 2026-10-17 run read. */
export const FORMAT_ROWS = Object.freeze([
  { name: 'QR', label: L('editor.field_options.decoder_qr'), looks: 'ריבוע של נקודות, שיכול להכיל טקסט, מספר או כתובת', example: 'LAPTOP-0042', result: 'נקרא' },
  { name: 'EAN-13', label: L('editor.field_options.decoder_ean13'), looks: 'פסים, ומתחתם 13 ספרות. הנפוץ על מוצרים בנקודות מכירה', example: '7290000012346', result: 'נקרא' },
  { name: 'EAN-8', label: L('editor.field_options.decoder_ean8'), looks: 'פסים, ומתחתם 8 ספרות', example: '72901236', result: 'נקרא' },
  { name: 'UPC-A', label: L('editor.field_options.decoder_upca'), looks: 'פסים, ומתחתם 12 ספרות', example: '036000291452', result: 'נקרא. בשדה שבו מסומן EAN-13 ולא UPC-A, הוא נשמר כ-13 ספרות עם 0 בהתחלה' },
  { name: 'Code 128', label: L('editor.field_options.decoder_code128'), looks: 'פסים, ומתחתם אותיות לועזיות, ספרות וסימנים', example: 'ASSET-0042', result: 'נקרא' },
  { name: 'Code 39', label: L('editor.field_options.decoder_code39'), looks: 'פסים, ומתחתם אותיות לועזיות גדולות, ספרות וכמה סימנים', example: 'TOOL-0042', result: 'נקרא' },
  { name: 'UPC-E', label: L('editor.field_options.decoder_upce'), looks: 'פסים קצרים, ומתחתם 8 ספרות', example: '01234565', result: 'לא נקרא בבדיקה, אף שהוא ברשימה' },
])

export const FORMAT_NOTES = Object.freeze([
  `בשדה חדש מסומנים ${L('editor.field_options.decoder_qr')}, ${L('editor.field_options.decoder_ean13')} ו${L('editor.field_options.decoder_ean8')}. השדה קורא רק את מה שמסומן: בבדיקה, שדה עם QR בלבד לא קרא ברקוד EAN-13 שהוצג לו.`,
  'כשבשדה מסומן רק EAN-13, ברקוד UPC-A של 12 ספרות נשמר כ-13 ספרות, עם 0 בהתחלה. מי שצריך את 12 הספרות כמו שהן מסמן גם UPC-A.',
  'ברקוד של מוצר שמתחיל ב-729 הוא מספר שהוקצה דרך GS1 ישראל. לפי GS1, הקידומת לא מעידה על ארץ הייצור של המוצר.',
  `UPC-E מופיע ברשימת ${L('editor.field_options.decoders')}, אבל בבדיקה של ${BARCODE_SCANNER_FIELD_VERIFIED_LABEL} השדה לא קרא אף אחד משני הקודים מהסוג הזה. בתוויות כאלה כדאי להוסיף לצד הסריקה שדה טקסט רגיל.`,
])

export const SETUP_STEPS = Object.freeze([
  {
    name: 'מוסיפים לטופס שדה סריקה',
    text: `בעורך לוחצים ${L('editor.field_panel.add_field')}, ובחלק ${L('editor.field_panel.input_fields')} בוחרים ${B('barcode')}. לשדה שקורא רק קודי QR יש בלוק משלו, ${B('qrcode')}: זה אותו שדה, עם QR בלבד. השדה מגיע בשם ״${BLOCKS.barcode.defaultName}״, ואפשר לשנות אותו, למשל ל״מספר הנכס״.`,
  },
  {
    name: 'בוחרים אילו ברקודים השדה יקרא',
    text: `בהגדרות השדה, בחלק ${L('editor.field_options.barcode_reader')}, פותחים את ${L('editor.field_options.decoders')} ומסמנים את הסוגים שיש על התוויות שלכם. בשדה חדש מסומנים QR, ‏EAN-13 ו-EAN-8. כדאי לסמן רק את מה שצריך, כי השדה קורא רק את הסוגים המסומנים.`,
  },
  {
    name: 'מחליטים אם הסריקה חובה',
    text: `ב${L('editor.field_state.label')} בוחרים ${L('editor.field_state.required')}, ואז אי אפשר לשלוח את הטופס בלי קוד בשדה. אין בשדה אפשרות להקליד, ולכן כשייתכן ברקוד קרוע או מטושטש, מוסיפים לידו שדה טקסט רגיל ולא מגדירים את הסריקה כחובה.`,
  },
  {
    name: 'מפרסמים ושולחים את הקישור',
    text: `מפרסמים את הטופס, ובלשונית ${L('forms.show.nav.share')} מעתיקים את הקישור, או את קוד ה-QR שמוביל אליו. הסורק נפתח בקישור הטופס עצמו, ולא בטופס שמוטמע באתר.`,
  },
  {
    name: 'בודקים מהטלפון',
    text: `פותחים את הקישור בטלפון, לוחצים ${L('forms.barcodeInput.clickToOpenCamera')}, מאשרים לדפדפן גישה למצלמה ומכוונים לברקוד. הקוד מופיע בשדה, ובלחיצה על ה-X שלידו (${L('forms.barcodeInput.clearValue')}) הוא נמחק וסורקים שוב.`,
  },
])

export const RESPONDENT_INTRO = `השדה זמין בשני סגנונות הטופס, ${L('forms.create.wizard.classic_name')} ו${L('forms.create.wizard.focused_name')}, בטלפון ובמחשב. בכל מצב, מה שמופיע בתוך השדה הוא אחד מאלה:`

/** What a respondent sees in each state, from BarcodeInput.vue and CameraUpload.vue. */
export const STATE_ROWS = Object.freeze([
  {
    state: 'לפני הסריקה',
    sees: `שם השדה, ומתחתיו ${L('forms.barcodeInput.clickToOpenCamera')} עם סמל של סורק`,
    next: 'לוחצים, והמצלמה נפתחת בתוך השדה',
  },
  {
    state: 'המצלמה פתוחה',
    sees: `התמונה מהמצלמה עם מסגרת לכיוון. בטלפון נפתחת קודם המצלמה האחורית, ויש כפתור ${L('forms.cameraUpload.switchCamera')}`,
    next: `מכוונים לברקוד. ה-X (${L('forms.cameraUpload.closeCamera')}) סוגר בלי לסרוק`,
  },
  {
    state: 'הקוד נקרא',
    sees: 'הקוד כטקסט בתוך השדה, ו-X למחיקה',
    next: `ממשיכים למלא, או מוחקים (${L('forms.barcodeInput.clearValue')}) וסורקים שוב`,
  },
  {
    state: 'הגישה למצלמה נחסמה',
    sees: `${L('forms.cameraUpload.allowCameraPermission')} ו${L('forms.cameraUpload.allowCameraPermissionDescription')}, עם ${L('forms.cameraUpload.tryAgain')} ו${L('forms.cameraUpload.gotIt')}`,
    next: `מאפשרים מצלמה בהגדרות האתר בדפדפן ולוחצים ${L('forms.cameraUpload.tryAgain')}. ${L('forms.cameraUpload.gotIt')} מחזיר לשדה`,
  },
  {
    state: 'אין מצלמה זמינה',
    sees: `${L('forms.cameraUpload.cameraDeviceError')} ו${L('forms.cameraUpload.cameraDeviceErrorDescription')}, עם ${L('forms.cameraUpload.tryAgain')} ו${L('forms.cameraUpload.goBack')}`,
    next: 'מופיע כשאין מצלמה, כשהיא תפוסה באפליקציה אחרת או כשהדפדפן לא מאפשר לפתוח אותה. סוגרים את האפליקציה האחרת, או ממלאים ממכשיר אחר',
  },
])

/** What the camera needs, each point verified in code or in the 2026-10-17 run. */
export const CAMERA_POINTS = Object.freeze([
  'הטופס צריך להיפתח בכתובת מאובטחת. דפדפנים מאפשרים גישה למצלמה רק בדפים מאובטחים (HTTPS), וקישורי הטפסים של Formy מוגשים כך.',
  'בפעם הראשונה הדפדפן שואל אם לאפשר לאתר להשתמש במצלמה. מי שסירב רואה הודעה עם הסבר, ומאפשר את המצלמה בהגדרות האתר בדפדפן.',
  'בטלפון נפתחת קודם המצלמה האחורית, ויש כפתור למעבר למצלמה הקדמית. במחשב נפתחת מצלמת הרשת, ושם אין כפתור מעבר.',
  'אחרי ששדה הסריקה מוצג על המסך, הפענוח לא צריך רשת: בבדיקה, טופס שנותק מהרשת קרא את הברקוד. השליחה כן צריכה חיבור, ובלעדיו מופיעה ההודעה ' + L('forms.send_connection_error'),
  'Formy שומרת רק את הקוד שנקרא, כטקסט. התמונה מהמצלמה לא נשמרת ולא נשלחת לשרת.',
  'בדפדפן שנפתח מתוך אפליקציה אחרת, כמו קישור שנפתח מתוך צ׳אט, הגישה למצלמה תלויה באפליקציה. כשהמצלמה לא נפתחת, פותחים את הקישור בכרום או בספארי.',
])

/** The embed check of 2026-10-17, and what the embed snippets write. */
export const EMBED_NOTE = Object.freeze({
  title: 'בטופס שמוטמע באתר, הסורק לא נפתח',
  text: `קודי ההטמעה של Formy, גם הטופס בתוך העמוד וגם החלון הקופץ, מציגים את הטופס בתוך מסגרת של האתר שלכם. דפדפנים לא נותנים מצלמה לדף בתוך מסגרת כזו בלי הרשאה מפורשת של האתר שמטמיע, וקודי ההטמעה של Formy לא מבקשים אותה. בבדיקה של ${BARCODE_SCANNER_FIELD_VERIFIED_LABEL}, לחיצה על ${L('forms.barcodeInput.clickToOpenCamera')} בטופס מוטמע הציגה ${L('forms.cameraUpload.allowCameraPermission')}, ושום ברקוד לא נקרא. בטופס עם שדה סריקה שולחים את קישור הטופס עצמו, בהודעה או בקוד QR.`,
})

export const DATA_INTRO = 'הקוד הוא תשובה רגילה בטופס: הוא מופיע בכל מקום שבו מופיעות התשובות, תמיד כטקסט.'

export const DATA_POINTS = Object.freeze([
  'בטבלת התגובות יש לשדה עמודה משלו, וכל קוד מופיע בה כמו שנקרא.',
  'בייצוא לאקסל (XLSX) הקוד נכתב כטקסט, ולכן אפס בהתחלה נשמר והמספר לא הופך לכתיב מדעי. בקובץ CSV שנפתח בלחיצה כפולה, אקסל עלול להציג מספר ארוך בכתיב מדעי ולמחוק אפס בהתחלה, ולכן לרשימת ברקודים עדיף XLSX.',
  'בחיבור ל-Google Sheets כל תגובה נכתבת כשורה, והקוד נכתב בה כטקסט.',
  'בקובץ ה-PDF של התגובה הקוד מופיע כטקסט, כמו בשאר השדות.',
  `לוגיקה מותנית עובדת על הקוד, עם תנאים כמו ${L('form_logic.comparators.starts_with')} 729, ${L('form_logic.comparators.equals')} קוד מסוים, או ${L('form_logic.comparators.is_not_empty')}, כדי להציג שאלה רק אחרי שנסרק קוד.`,
  `קישור עם ${L('forms.share.url_prefill.cta')} יכול להביא את הקוד מוכן: טופס שנפתח מקישור עם מזהה השדה וקוד מציג את הקוד בשדה, בלי מצלמה. מדבקת QR שנוצרה מקישור כזה, בכל מחולל QR, פותחת טופס תקלה שמספר המכשיר כבר בתוכו.`,
])

export const SCREENSHOTS_CAPTURED_AT = BARCODE_SCANNER_FIELD_VERIFIED_AT
const SCREENSHOT_NOTE = 'צילום מסך מהמוצר בהרצה מקומית, עם נתונים בדויים.'
const CAMERA_NOTE = 'המצלמה בהרצה הייתה מצלמה מדומה של הדפדפן, שהציגה ברקוד שנוצר במחשב.'

export const SCREENSHOTS = Object.freeze({
  idle: Object.freeze({
    webp: '/img/product/barcode-scanner-field-idle-he.webp',
    jpg: '/img/product/barcode-scanner-field-idle-he.jpg',
    width: 640,
    height: 656,
    alt: `טופס קליטת מלאי בטלפון לפני הסריקה: השדה ״${WAREHOUSE_TEMPLATE.field}״, ובתוכו סמל של סורק והכפתור ${L('forms.barcodeInput.clickToOpenCamera')}. מתחתיו ההסבר ״${WAREHOUSE_TEMPLATE.help}״`,
    caption: `לפני הסריקה: השדה מתבנית הקליטה, עם ${L('forms.barcodeInput.clickToOpenCamera')}. ${SCREENSHOT_NOTE}`,
  }),
  scanning: Object.freeze({
    webp: '/img/product/barcode-scanner-field-scanning-he.webp',
    jpg: '/img/product/barcode-scanner-field-scanning-he.jpg',
    width: 640,
    height: 656,
    alt: `אותו שדה בזמן הסריקה: תמונת המצלמה בתוך השדה, ובה תווית עם ברקוד שעוד לא בפוקוס, מסגרת של ארבע פינות לכיוון, וכפתורים למעבר בין המצלמות ולסגירת המצלמה.`,
    caption: `המצלמה פתוחה בתוך השדה. ${SCREENSHOT_NOTE} ${CAMERA_NOTE}`,
  }),
  scanned: Object.freeze({
    webp: '/img/product/barcode-scanner-field-scanned-he.webp',
    jpg: '/img/product/barcode-scanner-field-scanned-he.jpg',
    width: 640,
    height: 656,
    alt: `אחרי הסריקה: בשדה ״${WAREHOUSE_TEMPLATE.field}״ כתוב הקוד 7290000012346, וליד הקוד X למחיקה. מתחת לשדה מתחיל השדה ״${WAREHOUSE_TEMPLATE.nextField}״.`,
    caption: `כשנייה אחרי שהברקוד נכנס לפוקוס, הקוד כתוב בשדה. ${SCREENSHOT_NOTE} ${CAMERA_NOTE}`,
  }),
  editor: Object.freeze({
    webp: '/img/product/barcode-scanner-field-editor-he.webp',
    jpg: '/img/product/barcode-scanner-field-editor-he.jpg',
    width: 1200,
    height: 944,
    alt: `עורך הטפסים של Formy: בצד, הגדרות השדה ״${WAREHOUSE_TEMPLATE.field}״, ובהן הרשימה ${L('editor.field_options.decoders')} פתוחה: ${L('editor.field_options.decoder_qr')}, ${L('editor.field_options.decoder_ean13')} ו${L('editor.field_options.decoder_ean8')} מסומנים ב-V, ומתחתם ${L('editor.field_options.decoder_upca')}, ${L('editor.field_options.decoder_upce')}, ${L('editor.field_options.decoder_code128')} ו${L('editor.field_options.decoder_code39')}. במרכז, התצוגה המקדימה של ״${WAREHOUSE_TEMPLATE.formTitle}״ עם השדה והכפתור ${L('forms.barcodeInput.clickToOpenCamera')}.`,
    caption: `בחירת הברקודים בהגדרות השדה, בטופס מתבנית קליטת המלאי, שבה מסומנים EAN-13 ו-EAN-8. ${SCREENSHOT_NOTE}`,
  }),
  denied: Object.freeze({
    webp: '/img/product/barcode-scanner-field-denied-he.webp',
    jpg: '/img/product/barcode-scanner-field-denied-he.jpg',
    width: 640,
    height: 656,
    alt: `השדה בטלפון אחרי שהגישה למצלמה נחסמה: הכותרת ${L('forms.cameraUpload.allowCameraPermission')}, ההסבר ${L('forms.cameraUpload.allowCameraPermissionDescription')}, והכפתורים ${L('forms.cameraUpload.tryAgain')} ו${L('forms.cameraUpload.gotIt')}.`,
    caption: `מה רואה מי שלא אישר גישה למצלמה. ${SCREENSHOT_NOTE}`,
  }),
  responses: Object.freeze({
    webp: '/img/product/barcode-scanner-field-responses-he.webp',
    jpg: '/img/product/barcode-scanner-field-responses-he.jpg',
    width: 1200,
    height: 611,
    alt: `טבלת התגובות של ״${WAREHOUSE_TEMPLATE.formTitle}״ עם ארבע תגובות. בעמודה ״${WAREHOUSE_TEMPLATE.field}״ הקודים 7290000056784, ‏72901236, ‏7290000056784 ו-7290000012346, ולידם שם המוצר, הכמות שהתקבלה ומצב הפריט.`,
    caption: `ארבע קליטות שנסרקו בטלפון, שורה לכל קליטה. שמן הזית נקלט פעמיים, בשני משלוחים. ${SCREENSHOT_NOTE}`,
  }),
})

export const USES_INTRO = 'ארבעה תהליכים שבהם הסריקה חוסכת הקלדה, עם מה שמגדירים בטופס ועם המקום שבו Formy עוצרת.'

export const USE_CASES = Object.freeze([
  {
    id: 'stock',
    title: 'ספירת מלאי וקליטת סחורה בטלפון',
    who: 'מחסנאי, בעל חנות או מנהל מחסן שסופרים מדף אחרי מדף',
    setup: `שדה ${B('barcode')} עם EAN-13 ו-EAN-8, שדה כמות ושדה מיקום. מפעילים ${L('editor.form_settings.submission.re_fillable')}: אחרי כל שמירה מופיע כפתור למילוי נוסף (בתבנית הקליטה, ״${WAREHOUSE_TEMPLATE.refill}״), וסורקים את הפריט הבא. כל פריט נשמר כתגובה, והייצוא לאקסל הוא רשימת הספירה.`,
    limits: `Formy לא מחשבת יתרות, לא מושכת שם מוצר לפי ברקוד ואין לה חיבור מובנה למערכת המלאי שלכם (כל תגובה אפשר לשלוח הלאה ב-Webhook, בכל המסלולים). מ-${updatePlan}, ${L('editor.form_settings.submission.action_update')} לפי שדה הסריקה מעדכן את השורה של קוד שכבר נספר במקום להוסיף שורה, והכמות החדשה מחליפה את הקודמת ולא מתווספת אליה.`,
  },
  {
    id: 'equipment',
    title: 'מסירה והחזרה של ציוד, עם חתימה',
    who: 'צוות IT, מחסן כלים או ספרייה של ציוד שמסרו לעובד או ללקוח',
    setup: 'מדבקת QR או קוד 128 עם מספר הנכס, ובטופס: שדה סריקה, שם העובד, מסירה או החזרה, מצב הפריט וחתימה. כל מסירה וכל החזרה נשמרות כתגובה נפרדת, וכך שתיהן נשארות בתיעוד.',
    limits: `כל תגובה חתומה נספרת במכסת המסמכים החתומים של המסלול (ב-Free, ‏${number(FREE_SIGNED_DOCUMENTS)} בחודש). Formy לא יודעת אצל מי פריט נמצא עכשיו: זה עולה מהתגובות. ${L('editor.form_settings.submission.action_update')} לא מתאים כאן, כי הוא היה מעדכן את רשומת המסירה במקום לשמור את ההחזרה לצידה.`,
  },
  {
    id: 'field',
    title: 'דוח שירות בשטח והזמנות עבודה',
    who: 'טכנאי מיזוג, מעליות, מחשוב או אחזקה שמתעד ביקור אצל לקוח',
    setup: `הטכנאי סורק את המדבקה של המכשיר לתוך דוח השירות, ממלא מה נעשה, ומצרף תמונות וחתימת לקוח. העלאת תמונות בטופס זמינה מ-${uploadPlan}.`,
    limits: 'בלי קליטה אי אפשר לשלוח, ואין תור ששולח אחר כך. הסריקה מזהה את המכשיר; היא לא מוכיחה שהעבודה נעשתה.',
  },
  {
    id: 'tickets',
    title: 'כניסה לאירוע לפי הקוד שעל הכרטיס',
    who: 'מארגני אירועים וכנסים שמנפיקים כרטיסים עם QR במערכת אחרת',
    setup: 'בכניסה, הסדרן סורק את הקוד שבכרטיס לטופס כניסה, והתגובות הן רשימת מי שנכנס ומתי.',
    limits: `Formy לא בודקת שהכרטיס תקף. כדי שכרטיס שכבר נסרק לא יישלח שוב, מוסיפים לשדה הסריקה ${L('editor.field_panel.advanced_validation')} עם ${L('form_logic.comparators.does_not_exist_in_submissions')}, בכל המסלולים. מ-${updatePlan}, ${L('editor.form_settings.submission.action_update')} לפי הקוד שומר שורה אחת לכל כרטיס, אבל לא עוצר כניסה חוזרת.`,
  },
])

export const TEMPLATES_INTRO = 'שתי תבניות בגלריה כבר כוללות שדה סריקה. בשלישית מוסיפים אותו בעצמכם, בשני השלבים הראשונים שלמעלה.'

/** Templates the page names. `scan` is the field as the live template has it (GET /api/templates/<slug>, 2026-10-17). */
export const TEMPLATE_ITEMS = Object.freeze([
  {
    slug: WAREHOUSE_TEMPLATE.slug,
    label: WAREHOUSE_TEMPLATE.name,
    scan: Object.freeze({ field: WAREHOUSE_TEMPLATE.field, decoders: WAREHOUSE_TEMPLATE.decoders, required: true }),
    text: `שדה החובה ״${WAREHOUSE_TEMPLATE.field}״ קורא EAN-13 ו-EAN-8, ואחריו שם המוצר, הכמות שהתקבלה, מצב הפריט ומי קלט. זו התבנית שבצילומים בעמוד.`,
  },
  {
    slug: 'interactive-feedback-qr-scan-form-template',
    label: 'תבנית למשוב אינטראקטיבי עם סריקת QR',
    scan: Object.freeze({ field: 'סריקת קוד QR', decoders: Object.freeze(['qr_reader']), required: false }),
    text: 'שדה ״סריקת קוד QR״ שאינו חובה, לקוד שעל מוצר או על כרטיס, ולצידו משוב חופשי.',
  },
  {
    slug: 'employee-equipment-handover-form-template',
    label: 'תבנית לטופס מסירת ציוד לעובד והחזרתו',
    scan: null,
    text: `אין בה שדה סריקה. מוסיפים אותו ליד ״${HANDOVER_ASSET_FIELD}״, כדי שהמספר ייסרק מהמדבקה ולא יוקלד, ומשאירים את שדה הטקסט למדבקה שלא נסרקת.`,
  },
])

export const TRIAL_NOTE = 'בתקופת הניסיון של 14 יום, במסלול Basic, כל מה שבעמוד כלול.'

export const LIMIT_ROWS = Object.freeze([
  { limit: 'קודים בכל סריקה', value: 'אחד. המצלמה נסגרת כשהקוד נקרא' },
  { limit: 'שדות סריקה בטופס', value: `כמה שרוצים, בתוך מגבלת השדות של המסלול (ב-Free, עד ${number(FREE_FIELDS_PER_FORM)} שדות)` },
  { limit: 'ברקודים שנקראו בבדיקה', value: 'QR, ‏EAN-13, ‏EAN-8, ‏UPC-A, ‏Code 128, ‏Code 39' },
  { limit: 'UPC-E', value: 'ברשימה, אבל לא נקרא בבדיקה' },
  { limit: 'הקלדה ידנית', value: 'אין. השדה מקבל רק סריקה, או ערך מקישור ממולא מראש' },
  { limit: 'בתוך רשימת פריטים', value: 'לא. שדה סריקה לא נכנס לרשימת פריטים' },
  { limit: 'איפה המצלמה נפתחת', value: 'בקישור הטופס, בטלפון ובמחשב עם מצלמה. לא בטופס מוטמע' },
  { limit: 'חיבור לרשת', value: 'צריך כדי לפתוח את הטופס ואת המסך של שדה הסריקה, וכדי לשלוח. הסריקה עצמה לא צריכה' },
  { limit: 'מה נשמר', value: 'הקוד, כטקסט. בלי התמונה' },
])

export const NOT_SUPPORTED = Object.freeze([
  'אין הקלדה ידנית בשדה הסריקה. כשברקוד קרוע או מטושטש, צריך לידו שדה טקסט רגיל. מאותה סיבה, סורק ברקוד חיצוני שמתחבר כמקלדת מקליד לשדה טקסט, לא לשדה הסריקה.',
  'אין סריקה רציפה של כמה קודים לתגובה אחת: כל לחיצה קוראת קוד אחד לשדה אחד, ושדה סריקה לא נכנס לרשימת פריטים. לכמה פריטים, שולחים תגובה לכל פריט או מוסיפים כמה שדות סריקה.',
  'Formy לא בודקת את הקוד מול רשימה: לא מול המלאי, לא מול כרטיסים תקפים ולא מול קטלוג. היא גם לא מושכת שם או מחיר של מוצר לפי הברקוד.',
  'קוד שכבר נסרק לא נחסם מעצמו: חוסמים אותו ב' + L('editor.field_panel.advanced_validation') + ' עם ' + L('form_logic.comparators.does_not_exist_in_submissions') + ' (בכל המסלולים), או מעדכנים את השורה הקיימת ב' + L('editor.form_settings.submission.action_update') + ` לפי שדה הסריקה, מ-${updatePlan}.`,
  'UPC-E נמצא ברשימת הסוגים, אבל בבדיקה השדה לא קרא קודים מהסוג הזה.',
  'Data Matrix, ‏PDF417, ‏Aztec, ‏ITF ו-Codabar לא נמצאים ברשימת הסוגים.',
  'הסורק לא נפתח בטופס שמוטמע באתר בקוד ההטמעה של Formy.',
  'אין מצב עבודה בלי רשת: הטופס נטען ונשלח דרך האינטרנט, ואין תור ששולח תגובות כשהחיבור חוזר.',
  'Formy לא מפיקה ברקודים או תוויות לפריטים שלכם. הקוד היחיד ש-Formy יוצרת הוא קוד QR שפותח את הטופס, בלשונית השיתוף.',
])

/**
 * Other tools, from their own documentation, read on the verification date.
 * Each row says only what the vendor's pages state; "לא מתואר" means the
 * pages cited do not describe it, not that the tool lacks it.
 */
export const COMPARISON_READ_AT = BARCODE_SCANNER_FIELD_VERIFIED_AT
export const COMPARISON_NOTE = `כל שורה אומרת רק מה שכתוב בתיעוד של הכלי עצמו, כפי שנקרא ב-${BARCODE_SCANNER_FIELD_VERIFIED_LABEL}. ״לא מתואר״ פירושו שהדפים שמצוטטים לא מתארים את זה, ולא בהכרח שהכלי לא יודע לעשות את זה.`

export const COMPARISON_ROWS = Object.freeze([
  {
    tool: 'Formy',
    browser: 'כן: בקישור הטופס, בטלפון ובמחשב. לא בטופס מוטמע',
    formats: 'QR, ‏EAN-13, ‏EAN-8, ‏UPC-A, ‏Code 128, ‏Code 39',
    manual: 'אין',
    many: 'קוד אחד לכל שדה',
    plan: 'כל המסלולים, כולל Free',
    sources: [],
  },
  {
    tool: 'Google Forms',
    browser: 'אין סוג שאלה של סריקה ברשימת סוגי השאלות',
    formats: 'לא רלוונטי',
    manual: 'לא רלוונטי',
    many: 'לא רלוונטי',
    plan: 'לא רלוונטי',
    sources: [{ label: 'Choose a type of question', url: 'https://support.google.com/docs/answer/7322334?hl=en' }],
  },
  {
    tool: 'Google AppSheet',
    browser: 'סריקה באפליקציה בנייד בלבד. לפי Google, לא בדפדפן',
    formats: 'Codabar, ‏Code 39, ‏Code 93, ‏Code 128, ‏Data Matrix, ‏EAN-8, ‏EAN-13, ‏ITF, ‏PDF417, ‏QR, ‏UPC-A, ‏UPC-E',
    manual: 'לא מתוארת. סורק חיצוני שמתחבר כמקלדת מקליד לשדה',
    many: 'לא מתואר',
    plan: 'Core או Enterprise',
    sources: [{ label: 'Use a barcode scanner', url: 'https://support.google.com/appsheet/answer/10106618?hl=en' }],
  },
  {
    tool: 'Microsoft Forms ו-Power Apps',
    browser: 'ב-Forms אין סוג שאלה של סריקה. ב-Power Apps יש רכיב ״Barcode reader״, שלפי Microsoft לא סורק בדפדפן',
    formats: 'ב-Power Apps באנדרואיד וב-iOS: QR, ‏Data Matrix, ‏Aztec, ‏Code 128, ‏Code 39, ‏EAN, ‏UPC ועוד',
    manual: 'Microsoft ממליצה להוסיף שדה טקסט לצידו',
    many: 'ב-Power Apps: אפשר לסרוק כמה ברקודים ברצף',
    plan: 'לא מתואר',
    sources: [
      { label: 'Create a form with Microsoft Forms', url: 'https://support.microsoft.com/en-us/forms/create-a-form-with-microsoft-forms' },
      { label: 'Barcode reader control', url: 'https://learn.microsoft.com/en-us/power-apps/maker/canvas-apps/controls/control-barcodereader' },
    ],
  },
  {
    tool: 'Jotform',
    browser: 'ווידג׳ט ״Barcode Scanner״ בתוך הטופס, במצלמה של טלפון, טאבלט או מחשב',
    formats: 'ברקודים חד-ממדיים כמו Code 128 ו-EAN, וחלק מהקודים הדו-ממדיים, כמו QR',
    manual: 'לא מתוארת. אפשר להעלות תמונה של הברקוד',
    many: 'ווידג׳ט נפרד, ״Multi Barcode Scanner״, שומר כמה קודים בתגובה אחת',
    plan: 'Jotform מתארת את הווידג׳ט כחינמי',
    sources: [
      { label: 'Barcode Scanner', url: 'https://www.jotform.com/widgets/barcode-scanner' },
      { label: 'Set up the Barcode Scanner', url: 'https://www.jotform.com/help/how-to-add-and-set-up-the-barcode-scanner-widget-on-your-form/' },
      { label: 'Multi Barcode Scanner', url: 'https://www.jotform.com/widgets/multi-barcode-scanner' },
    ],
  },
  {
    tool: 'Zoho Forms',
    browser: '״Scanner Input״ בשדות טקסט, מספר ואימייל, בדפדפן ובאפליקציה',
    formats: 'לפי ״Scan Modes״. הסוגים לא מפורטים',
    manual: 'אפשר להתיר עריכה של מה שנסרק',
    many: 'לא מתואר',
    plan: '״סריקה ומילוי״ מסומן בכל המסלולים, כולל החינמי',
    sources: [
      { label: 'Field properties', url: 'https://help.zoho.com/portal/en/kb/forms/field-types/field-properties/articles/field-properties' },
      { label: 'Pricing', url: 'https://www.zoho.com/forms/pricing.html' },
    ],
  },
  {
    tool: 'Fulcrum',
    browser: 'שדה ״Barcode / QR Code״ במצלמת המכשיר. סריקה בדפדפן לא מתוארת',
    formats: 'UPC-E, ‏Code 39, ‏EAN-13, ‏EAN-8, ‏Code 93, ‏Code 128, ‏PDF417, ‏QR, ‏Aztec, ‏ITF, ‏Data Matrix',
    manual: 'אפשר להקליד את הקוד',
    many: 'לא מתואר',
    plan: 'Professional, ‏43 דולר למשתמש לחודש',
    sources: [
      { label: 'How do I scan barcodes', url: 'https://help.fulcrumapp.com/en/articles/74162-how-do-i-scan-barcodes-or-qr-codes' },
      { label: 'Pricing', url: 'https://www.fulcrumapp.com/pricing/' },
    ],
  },
  {
    tool: 'GoCanvas',
    browser: 'שדה ״Barcode״ באפליקציות לאנדרואיד ול-iOS, ובמצלמת הרשת ב-Web Client עם התחברות. לא בטפסים הציבוריים',
    formats: 'באנדרואיד: QR, ‏Data Matrix, ‏Code 128, ‏Code 39, ‏EAN-13, ‏EAN-8, ‏UPC-A, ‏UPC-E ועוד',
    manual: 'לחיצה ארוכה על השדה מאפשרת להקליד',
    many: 'לא מתואר',
    plan: 'לא מתואר',
    sources: [
      { label: 'Does GoCanvas offer barcode scanning', url: 'https://help.gocanvas.com/hc/en-us/articles/26399629608727-Does-GoCanvas-offer-barcode-scanning' },
      { label: 'GoCanvas Web Client', url: 'https://help.gocanvas.com/hc/en-us/articles/44010327010839-GoCanvas-Web-Client' },
      { label: 'Public Forms', url: 'https://help.gocanvas.com/hc/en-us/articles/26358893778455-Get-Started-with-GoCanvas-Public-Forms' },
    ],
  },
  {
    tool: 'Fillout, ‏Tally ו-Typeform',
    browser: 'אין שדה סריקה ברשימות סוגי השאלות שלהם',
    formats: 'לא רלוונטי',
    manual: 'לא רלוונטי',
    many: 'לא רלוונטי',
    plan: 'לא רלוונטי',
    sources: [
      { label: 'Fillout: question types', url: 'https://www.fillout.com/help/question-types' },
      { label: 'Tally: input blocks', url: 'https://tally.so/help/input-blocks' },
      { label: 'Typeform: question types', url: 'https://help.typeform.com/hc/en-us/articles/360051789692-Question-types' },
    ],
  },
])

/** Official sources the page cites for the browser and barcode facts, with the date read. */
export const OFFICIAL_SOURCES = Object.freeze([
  { label: 'MDN: getUserMedia() זמין רק בדפים מאובטחים', url: 'https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia' },
  { label: 'MDN: הרשאת מצלמה בתוך מסגרת (Permissions-Policy: camera)', url: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Permissions-Policy/camera' },
  { label: 'GS1: רשימת הקידומות, 729 ל-GS1 ישראל', url: 'https://www.gs1.org/standards/id-keys/company-prefix' },
  { label: 'GS1 ישראל: ברקוד EAN-13', url: 'https://www.gs1il.org/ean-13/' },
  { label: 'WebKit: גישה למצלמה בספארי מאז iOS 11', url: 'https://webkit.org/blog/7726/announcing-webrtc-and-media-capture/' },
])

export const FAQ_ITEMS = Object.freeze([
  {
    question: 'אפשר לסרוק ברקוד לתוך טופס בלי להתקין אפליקציה?',
    answer: `כן. שדה ${B('barcode')} פותח את המצלמה מתוך הדפדפן שבו הטופס פתוח, בטלפון או במחשב. מי שממלא לוחץ ${L('forms.barcodeInput.clickToOpenCamera')}, מאשר גישה למצלמה, והקוד נכתב בשדה.`,
  },
  {
    question: 'אילו סוגי ברקוד השדה קורא?',
    answer: `QR, ‏EAN-13, ‏EAN-8, ‏UPC-A, ‏Code 128 ו-Code 39, לפי מה שמסמנים ב${L('editor.field_options.decoders')}. בשדה חדש מסומנים QR, ‏EAN-13 ו-EAN-8. UPC-E מופיע ברשימה, אבל בבדיקה של ${BARCODE_SCANNER_FIELD_VERIFIED_LABEL} הוא לא נקרא.`,
  },
  {
    question: 'מה ההבדל בין ״קורא ברקוד״ ל״קורא קוד QR״?',
    answer: `זה אותו שדה. ${B('qrcode')} מגיע עם QR בלבד, ו${B('barcode')} מגיע עם QR, ‏EAN-13 ו-EAN-8. בשניהם אפשר לשנות את הסוגים בהגדרות השדה.`,
  },
  {
    question: 'מה קורה אם מי שממלא לא מאשר גישה למצלמה?',
    answer: `בשדה מופיע ${L('forms.cameraUpload.allowCameraPermission')} עם הסבר איך לאפשר את המצלמה בהגדרות הדפדפן, וכפתורים ${L('forms.cameraUpload.tryAgain')} ו${L('forms.cameraUpload.gotIt')}. בלי מצלמה אי אפשר לסרוק, ולכן כדאי לשים לידו שדה טקסט ולא להגדיר את הסריקה כחובה.`,
  },
  {
    question: 'הסריקה עובדת באייפון?',
    answer: 'הסורק משתמש בגישה למצלמה של הדפדפן, שספארי ב-iOS תומך בה מאז iOS 11, בדף מאובטח ואחרי אישור. הבדיקה שלנו נעשתה בכרומיום, במסך בגודל של טלפון. אם המצלמה לא נפתחת מתוך אפליקציה אחרת, פותחים את הקישור בספארי.',
  },
  {
    question: 'אפשר לסרוק גם במחשב?',
    answer: 'כן, עם מצלמת רשת. במחשב נפתחת מצלמת הרשת, ואין כפתור למעבר בין מצלמות. בבדיקה במסך מחשב הברקוד נקרא כמו בטלפון.',
  },
  {
    question: 'הסריקה עובדת בטופס שמוטמע באתר שלי?',
    answer: `לא. בטופס שמוטמע בקוד ההטמעה של Formy, הדפדפן לא נותן לטופס את המצלמה, ומופיע ${L('forms.cameraUpload.allowCameraPermission')}. בטופס עם שדה סריקה שולחים את קישור הטופס עצמו, או קוד QR שמוביל אליו.`,
  },
  {
    question: 'הסריקה עובדת בלי אינטרנט?',
    answer: `חלקית. הפענוח נעשה בטלפון, ולכן אחרי ששדה הסריקה מוצג על המסך, הסריקה עובדת גם בלי רשת. כדי לפתוח את הטופס וכדי לשלוח צריך חיבור, ושליחה בלי חיבור מציגה ${L('forms.send_connection_error')} אין תור ששולח אחר כך.`,
  },
  {
    question: 'אפשר לסרוק כמה מוצרים לתגובה אחת?',
    answer: 'לא ברצף. כל לחיצה קוראת קוד אחד לשדה אחד, ושדה סריקה לא נכנס לרשימת פריטים. לספירת מלאי שולחים תגובה לכל פריט, וטופס לשליחה חוזרת מציג מיד אחרי השמירה כפתור שפותח טופס חדש.',
  },
  {
    question: 'איך עושים ספירת מלאי עם הטלפון?',
    answer: `בונים טופס עם שדה סריקה, שדה כמות ושדה מיקום, ומפעילים ${L('editor.form_settings.submission.re_fillable')}. סופרים מדף אחרי מדף: סורקים, כותבים כמות, שומרים, וממשיכים לפריט הבא. בסוף מייצאים את התגובות לאקסל, וזו רשימת הספירה.`,
  },
  {
    question: 'איך נמנעים מרישום כפול של אותו פריט?',
    answer: `מ-${updatePlan}: ב${L('editor.settings_modal.submission')} בוחרים ${L('editor.form_settings.submission.action_update')}, וב${L('editor.form_settings.submission.properties_to_check')} את שדה הסריקה. סריקה של קוד שכבר יש לו תגובה מעדכנת אותה במקום להוסיף חדשה. בכל המסלולים אפשר גם לסרב לקוד שכבר נשלח: ב${L('editor.field_panel.advanced_validation')} של שדה הסריקה בוחרים ${L('form_logic.comparators.does_not_exist_in_submissions')}, ושליחה עם קוד כזה נעצרת בהודעת שגיאה.`,
  },
  {
    question: 'אפשר להקליד את המספר כשהברקוד לא נסרק?',
    answer: 'לא בשדה הסריקה עצמו. כשתוויות עלולות להיות פגומות, מוסיפים לידו שדה טקסט רגיל, ולא מגדירים את הסריקה כחובה.',
  },
  {
    question: 'הקודים יגיעו לאקסל או ל-Google Sheets?',
    answer: 'כן, כטקסט. בייצוא XLSX ובגיליון של Google Sheets הקוד נשמר כמו שנקרא, כולל אפס בהתחלה. בקובץ CSV שנפתח בלחיצה כפולה, אקסל עלול להציג מספר ארוך בכתיב מדעי.',
  },
  {
    question: 'Google Forms יודע לסרוק ברקוד?',
    answer: `לא. ברשימת סוגי השאלות של Google Forms, כפי שנקראה ב-${BARCODE_SCANNER_FIELD_VERIFIED_LABEL}, אין שאלת סריקה. Google מתעדת סריקה ב-AppSheet, אבל רק באפליקציה בנייד ולא בדפדפן, ובמסלולי Core ו-Enterprise.`,
  },
  {
    question: 'זה אותו דבר כמו קוד QR לטופס?',
    answer: `לא. קוד QR לטופס מדפיסים על שלט, וסריקה שלו פותחת את הטופס. שדה הסריקה עובד בתוך טופס שכבר פתוח, וקורא קוד אל אחת התשובות. את קוד ה-QR של הטופס מוצאים בלשונית ${L('forms.show.nav.share')}.`,
  },
  {
    question: 'Formy שומרת את התמונה מהמצלמה?',
    answer: 'לא. התמונה מהמצלמה מפוענחת בדפדפן ולא נשלחת. בתגובה נשמר רק הקוד שנקרא, כטקסט.',
  },
  {
    question: 'כמה זה עולה?',
    answer: `שדה הסריקה כלול בכל המסלולים, כולל Free, שבו אפשר עד ${number(FREE_FIELDS_PER_FORM)} שדות בטופס. ${L('editor.form_settings.submission.action_update')} זמין מ-${updatePlan}, והעלאת תמונות מ-${uploadPlan}.`,
  },
])

export const RELATED_LINKS = Object.freeze([
  { to: '/features/qr-code-forms', label: 'קוד QR שפותח את הטופס' },
  { to: '/solutions/field-service-forms', label: 'טפסים לבעלי מקצוע ולשירות בשטח' },
  { to: '/guides/field-inspection', label: 'מדריך תהליך: דוח ביקורת בשטח עם ברקוד, תמונות וחתימה' },
  { to: '/features/responses-and-exports', label: 'טבלת התגובות וייצוא לאקסל' },
  { to: '/features/google-sheets-integration', label: 'חיבור טופס ל-Google Sheets' },
  { to: '/features/prefilled-links', label: 'טופס ממולא מראש וקישור אישי' },
  { to: '/features/conditional-logic', label: 'לוגיקה מותנית בטופס' },
  { to: '/features/digital-signature', label: 'חתימה דיגיטלית בטופס' },
  { to: '/features/embed-forms', label: 'הטמעת טופס באתר' },
  { to: '/features/file-upload', label: 'העלאת תמונות וקבצים בטופס' },
  { to: '/compare/zoho-forms', label: 'Formy מול Zoho Forms: השוואה מלאה' },
])
