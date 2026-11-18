/**
 * @fileoverview /features/google-drive-integration: files uploaded in a form,
 * and the signatures drawn in it, copied into the owner's Google Drive, into a
 * folder Formy creates, sorted into subfolders named after the answers.
 *
 * Capability manifest ids `google-drive`, `google-sheets`, `item-rows`,
 * `response-pdf`, `signing-flow`, `editable-submissions`,
 * `partial-submissions`, `submission-retention`, `url-prefill`,
 * `duplicate-form`, `team-members`, `plan-and-usage` and `templates`
 * (client/data/capabilities.js and capability-knowledge/); /features directory
 * rows `file-upload`, `signature-field` and `update-existing-record`
 * (data/seo/capability-directory.js). The page says what does NOT reach Drive
 * (the response PDF, later signatures in a signing round), so those
 * capabilities are listed too: the day either changes, the page is re-checked.
 *
 * Production, read on the verification date:
 * - /api/content/feature-flags (version 22b720cfb) publishes
 *   `integrations.google_drive: true` and `integrations_configured.google_drive: true`.
 * - The endpoint does not publish the delivery switches. The Terraform apply of
 *   the deploy that runs that version (deploy-prod run 38960696579, job
 *   117221554298, 2026-10-16 22:17 UTC) set
 *   GOOGLE_DRIVE_DELIVERY_RECEIPTS_ENABLED, SHEETS_RECEIPTS_ENABLED,
 *   SHEETS_COMPATIBLE_WORKERS and SHEETS_DRIVE_LINKS_ENABLED to true, from the
 *   repository variables (set 2026-09-15). So every Drive copy runs through
 *   DriveDeliveryProcessor (verified copies, retries) and the Sheets connection
 *   offers links to the Drive copy. `DELIVERY_IN_PRODUCTION` records it; the
 *   sentences that depend on it read it, so turning it off is one edit here.
 *
 * Plan gates (api/config/plans.php, the live plan matrix on the same day): the
 * Drive card needs `file_upload`, Lite and above (registry entry
 * client/data/forms/integrations.json: required_tier lite, required_feature
 * file_upload); answer-named subfolders need `drive_folder_routing`, Basic and
 * above. Both are in the 14-day Basic trial (it withholds bulk_send,
 * phone_delivery and team_invites only).
 *
 * Every number, plan, limit and interface label the page states lives in this
 * file, and test/unit/google-drive-integration-page.test.ts pins each one to
 * what makes it true: the folder rules to FolderPath, the delivery to the
 * registrar, processor and config, the scope to the OAuth driver, the plans to
 * plans.php and the plan matrix, every quoted label to client/i18n/lang/he.json
 * or the file that renders it, every competitor fact to that competitor's own
 * page.
 *
 * Brief and claims ledger: docs/seo/briefs/features/google-drive-integration.md.
 * Author: Tomer Gal (CTO). Approval: approved by Tomer Gal (CTO) — standing
 * approval, 2026-10-16.
 */

import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix.js'
import { PLAN_TIER_LABELS } from '../../lib/billing/plan-presentation.js'

export const GOOGLE_DRIVE_PATH = '/features/google-drive-integration'

/**
 * The capabilities whose state the page's claims depend on (page provenance),
 * including the ones it says do not reach Drive.
 */
export const GOOGLE_DRIVE_CAPABILITIES = Object.freeze([
  'google-drive',
  'file-upload',
  'signature-field',
  'google-sheets',
  'item-rows',
  'response-pdf',
  'signing-flow',
  'editable-submissions',
  'update-existing-record',
  'partial-submissions',
  'submission-retention',
  'responses-export',
  'url-prefill',
  'duplicate-form',
  'team-members',
  'plan-and-usage',
  'templates',
])

/** First published, and the day every fact below was last checked against production. */
export const GOOGLE_DRIVE_PUBLISHED_AT = '2026-10-17'
export const GOOGLE_DRIVE_VERIFIED_AT = '2026-10-17'
export const GOOGLE_DRIVE_VERIFIED_LABEL = '17 באוקטובר 2026'

/** The deployed version the facts were read from (`/api/content/feature-flags` `version`). */
export const PRODUCTION_VERSION_CHECKED = '22b720cfb'

/**
 * The production switches the page depends on, as read on the verification
 * date (see the file header for where each value comes from).
 */
export const DELIVERY_IN_PRODUCTION = Object.freeze({
  googleDrive: true,
  verifiedCopies: true,
  sheetsDriveLinks: true,
  deployRun: '38960696579',
})

/**
 * Claims that hold only while a switch above is on are tagged in their list
 * with `needs(<switch>, item)`: the checked copies, retries and edit copies
 * need `verifiedCopies`, and the Sheets links to the Drive copy need
 * `sheetsDriveLinks`. `forState` keeps a tagged item only while its switch is
 * on, so setting a switch to false in DELIVERY_IN_PRODUCTION takes every
 * sentence that depends on it off the page, and the page test checks that it
 * does. client/public/llms.txt is static: the test fails while its line still
 * says something a switch above no longer allows.
 */
const needs = (key, item) => Object.freeze({ needs: key, item })
const isTagged = (entry) => Boolean(entry) && typeof entry === 'object' && Object.prototype.hasOwnProperty.call(entry, 'needs')
export const forState = (entries, state = DELIVERY_IN_PRODUCTION) => Object.freeze(entries
  .filter((entry) => !isTagged(entry) || state[entry.needs] === true)
  .map((entry) => (isTagged(entry) ? entry.item : entry)))

/** The Sheets section and its screenshot show only while Sheets can link to the Drive copy. */
export const SHOW_SHEETS_SECTION = DELIVERY_IN_PRODUCTION.sheetsDriveLinks

/** Plan features the page names, as api/config/plans.php keys them. */
export const PLAN_FEATURES = Object.freeze({
  delivery: 'file_upload',
  routing: 'drive_folder_routing',
})

/** The limits the page states, each pinned by the test to the code that enforces it. */
export const LIMITS = Object.freeze({
  rootNameMaxChars: 100, // GoogleDriveIntegration::getValidationRules 'root_folder_name' max:100
  pathMaxChars: 255, // GoogleDriveIntegration::getValidationRules new MaxMentionTextLength(255)
  levelsMax: 5, // FolderPath::MAX_DEPTH
  levelNameMaxChars: 100, // FolderPath::MAX_SEGMENT_LENGTH
  fileNameKeptChars: 50, // StorageFileNameParser::getMovedFileName mb_substr(..., 0, 50)
  retryMinutes: [1, 5, 30], // config/google_drive.php delivery_retry_seconds [60, 300, 1800]
  retries: 3, // config/google_drive.php delivery_max_retries
  trialDays: 14, // config/formy.php plan_trial.days
  formyLinkHours: 24, // ExternalSubmissionFileLinkPolicy::DEFAULT_EXPIRATION_HOURS: a Formy file link in a sheet
  formyLinkMaxDays: 30, // ExternalSubmissionFileLinkPolicy::ALLOWED_EXPIRATION_HOURS, at most 720 hours
})

/** What an empty answer becomes (FolderPath::EMPTY_SEGMENT). */
export const EMPTY_FOLDER_NAME = 'ללא ערך'

/**
 * Interface labels the page quotes, keyed by their i18n path. The page writes
 * them through this map so a label is spelled one way, and the test compares
 * each with he.json.
 */
export const UI_LABELS = Object.freeze({
  'forms.show.nav.integrations': 'אינטגרציות',
  'forms.integrations.add_button': 'הוספת אינטגרציה',
  'integrations.google_drive.intro': 'קבצים שמועלים בטופס יישמרו אוטומטית ב-Google Drive שלכם.',
  'integrations.google_drive.account': 'בחירת חשבון Google',
  'integrations.google_drive.needs_file_field_title': 'הטופס הזה עדיין לא אוסף קבצים',
  'integrations.google_drive.optional_file_field_title': 'תיקייה נוצרת רק כשמצורף קובץ',
  'integrations.google_drive.root_folder': 'תיקיית השורש',
  'integrations.google_drive.root_folder_help': 'פורמי תיצור את התיקייה הזו ב-Drive שלכם. מטעמי אבטחה אנחנו לא מבקשים גישה לשאר הקבצים שלכם, ולכן אי אפשר לבחור תיקייה קיימת. תיקיית השורש עצמה שלכם לכל דבר — אפשר לשנות את שמה, להזיז אותה ולהוסיף לתוכה קבצים, והקבצים הבאים ימשיכו להגיע אליה. את תת-התיקיות שנוצרות בתוכה עדיף להשאיר במקומן: הן מזוהות לפי השם, ולכן תיקייה ששמה שונה או שהוזזה תיווצר מחדש בפעם הבאה.',
  'integrations.google_drive.folder_path': 'תיקיות משנה לפי שדות הטופס',
  'integrations.google_drive.folder_path_upgrade': 'מיון הקבצים לתת-תיקיות לפי מה שמולא בטופס זמין ממסלול בייסיק ומעלה. בלעדיו הקבצים עדיין נשמרים ל-Drive, בתיקייה הראשית.',
  'integrations.google_drive.add_field': 'הוספת שדה',
  'integrations.google_drive.folder_preview': 'לדוגמה:',
  'integrations.google_account.connect': 'חיבור חשבון גוגל',
  'integrations.google_account.connected_label': 'חשבון Google המחובר',
  'integrations.google_account.reconnect_title': 'צריך הרשאה נוספת מגוגל',
  'integrations.google_account.reconnect_action': 'חיבור מחדש',
  'integrations.logic.heading': 'הגדרת לוגיקה',
  'integrations.logic.add_help': 'כרגע האינטגרציה רצה על כל תגובה',
  'common.save': 'שמירה',
  'integrations.card.events': 'אירועים קודמים',
  'integrations.events.status_success': 'הצליח',
  'integrations.events.status_skipped': 'לא נשלח',
  'integrations.events.status_error': 'נכשל',
  'integrations.events.reasons.no_files_submitted': 'לא צורפו קבצים לתגובה הזו, ולכן אין מה לשמור ב-Drive.',
  'integrations.events.reasons.drive_folder_routing_unavailable': 'הקבצים נשמרו ב-Drive, אבל בתיקיית השורש בלבד: מיון לתיקיות משנה לפי שדות הטופס דורש מסלול בייסיק ומעלה.',
  'integrations.events.reasons.drive_files_missing': 'הקבצים של התגובה הזו כבר לא נמצאים אצלנו, ולכן לא נשמר דבר ב-Drive. זה קורה כשקובץ נמחק או שפג תוקפו לפני שהאינטגרציה רצה.',
  'integrations.events.reasons.conditions_not_met': 'התנאים להרצת האינטגרציה לא התקיימו.',
  'integrations.events.messages.error': 'הרצת האינטגרציה נכשלה.',
  'integrations.google_sheets.file_links_title': 'קישורים לקבצים',
  'integrations.google_sheets.file_links_label': 'לאן יוביל הקישור?',
  'integrations.google_sheets.file_links_formy': 'הקובץ בפורמי',
  'integrations.google_sheets.file_links_drive_file': 'הקובץ ב-Google Drive',
  'integrations.google_sheets.file_links_drive_folder': 'התיקייה ב-Google Drive',
  'integrations.google_sheets.drive_source_label': 'חיבור Google Drive',
  'integrations.google_sheets.file_links_waiting_title': 'ממתינה לקבצים',
  'integrations.google_sheets.file_links_future_help': 'השינוי יחול רק על תגובות חדשות. השורות שכבר בגיליון והתגובות שנשמרו בפורמי לא ישתנו.',
  'integrations.google_sheets.file_links_permissions_help': 'הרשאות השיתוף לא משתנות. פתיחת הקישורים כפופה לגישה הקיימת ב-Google.',
  'integrations.google_sheets.file_links_folder_help': 'הקישור יפתח את התיקייה שאליה הועבר הקובץ בפועל. בתיקייה עשויים להיות גם קבצים מתגובות אחרות.',
  'mention.date_part_label': 'איזה חלק מהתאריך',
  'mention.date_part_year': 'שנה',
  'mention.date_part_month': 'חודש',
  'mention.date_part_help': 'תאריך מלא יוצר תיקייה לכל יום. אפשר לשלב שניים: שנה, לוכסן, חודש.',
  'editor.field_options.allow_multiple_files': 'העלאת כמה קבצים',
  'editor.field_options.allowed_file_types': 'סוגי קבצים מותרים',
  'editor.field_options.max_file_size': 'גודל קובץ מרבי (ב-MB)',
  'editor.form_settings.submission.retention_toggle': 'מחיקה אוטומטית של תגובות ישנות',
  'forms.fileInput.sizeLimit': 'עד {count}MB לכל קובץ',
  'editor.export.formats.attachments_zip': 'קבצים שהועלו · קובץ ZIP',
})

/**
 * Labels written into a component or a data file rather than the locale
 * file. The test checks that each file still holds the label.
 */
export const COMPONENT_LABELS = Object.freeze({
  'קובץ': 'client/data/blocks_types.json',
  'חתימה': 'client/data/blocks_types.json',
  'מסדי נתונים': 'client/data/forms/integrations.json',
  'חיבורים': 'client/components/users/settings/Modal.vue',
})

/**
 * Google's own Hebrew names for its places, as its Hebrew help pages print
 * them (read on the verification date; cited in GOOGLE_SOURCES).
 */
export const GOOGLE_LABELS = Object.freeze({
  myDrive: 'האחסון שלי',
  sharedDrive: 'אחסון שיתופי',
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

const G = (key) => {
  const label = GOOGLE_LABELS[key]
  if (!label) throw new Error(`Unknown Google label ${key}`)
  return `״${label}״`
}

const number = (value) => new Intl.NumberFormat('he-IL').format(value)

/** Bytes as the pricing page writes them: 10MB, 5GB. */
const size = (bytes) => {
  if (bytes === null || bytes === undefined) return 'ללא הגבלה'
  if (bytes >= 1_000_000_000) return `${number(bytes / 1_000_000_000)}GB`
  return `${number(bytes / 1_000_000)}MB`
}

export const TIER_NAMES = PLAN_TIER_LABELS
const tiers = FALLBACK_PLAN_MATRIX.tier_order
const feature = (tier, key) => FALLBACK_PLAN_MATRIX.tiers[tier].features[key] === true
const lowestTierWith = (key) => tiers.find((tier) => feature(tier, key))

/** The lowest plan with each (Lite and Basic today). */
export const DELIVERY_TIER = lowestTierWith(PLAN_FEATURES.delivery)
export const ROUTING_TIER = lowestTierWith(PLAN_FEATURES.routing)
const deliveryPlan = TIER_NAMES[DELIVERY_TIER]
const routingPlan = TIER_NAMES[ROUTING_TIER]

/** One row per plan, read from the plan matrix the pricing page renders. */
export const PLAN_ROWS = Object.freeze(tiers.map((tier) => {
  const plan = FALLBACK_PLAN_MATRIX.tiers[tier]
  const uploads = feature(tier, PLAN_FEATURES.delivery)
  return {
    tier,
    name: TIER_NAMES[tier],
    delivery: uploads ? 'כלול' : 'לא כלול',
    routing: feature(tier, PLAN_FEATURES.routing) ? 'כלול' : 'לא כלול',
    fileSize: uploads ? size(plan.limits.file_size_bytes) : 'אין העלאת קבצים',
    storage: size(plan.limits.workspace_storage_bytes),
  }
}))

/** "10MB בלייט, 25MB בבייסיק, …, 100MB במסלול ללא הגבלה": the per-file upload limit of each plan with uploads. */
export const FILE_SIZE_BY_PLAN = PLAN_ROWS
  .filter((row) => row.delivery === 'כלול')
  .map((row) => `${row.fileSize} ${row.tier === 'enterprise' ? `במסלול ${row.name}` : `ב${row.name}`}`)
  .join(', ')

/** The demo form in the screenshots and the opening example. */
export const DEMO_FORM = Object.freeze({
  title: 'העלאת מסמכים לדוח השנתי',
  account: 'office@example.com',
  root: 'מסמכי לקוחות',
  fields: Object.freeze(['שם הלקוח', 'שנת המס', 'המסמכים']),
  submit: 'שליחת המסמכים',
  // What a response from the client דנה לוי, for 2025, files under.
  exampleClient: 'דנה לוי',
  exampleYear: '2025',
  maxFileSizeMb: 10,
})

/** The folder a response of the demo form lands in, and the line the connection's history shows for it. */
export const DEMO_FOLDER = `${DEMO_FORM.root} / ${DEMO_FORM.exampleClient} / ${DEMO_FORM.exampleYear}`
export const HISTORY_SAVED_LINE = 'הקבצים נשמרו ב-Drive, בתיקייה: {folder}'.replace('{folder}', DEMO_FOLDER)
const SIZE_LIMIT_LINE = UI_LABELS['forms.fileInput.sizeLimit'].replace('{count}', String(DEMO_FORM.maxFileSizeMb))
/** The upload area's prompt, the plural form of forms.fileInput.chooseFiles. */
export const CHOOSE_FILES_LINE = 'בחרו קבצים או גררו אותם לכאן'

export const PAGE = Object.freeze({
  title: 'שמירת קבצים מטופס ב-Google Drive, תיקייה לכל לקוח',
  description: 'קבצים וחתימות שמגיעים בטופס של Formy נשמרים אוטומטית בתיקייה ב-Google Drive שלכם, בלי חשבון Google לממלאים. מלייט; תת-תיקיות לפי תשובות מבייסיק.',
  eyebrow: 'יכולות Formy · חיבורים',
  heading: 'שמירת קבצים מטופס ב-Google Drive: כל קובץ בתיקייה של הלקוח שלו',
  breadcrumb: 'שמירת קבצים ב-Google Drive',
  answer: `בחיבור Google Drive של Formy, כל קובץ שמועלה בטופס, וגם החתימה שצוירה בו, מועתקים לתיקייה ב-Google Drive שלכם אחרי שהתגובה נשמרת. מי שממלא את הטופס לא צריך חשבון Google ולא מתחבר לשום דבר. ב${L('integrations.google_drive.folder_path')} מחלקים את הקבצים לפי התשובות: מסמכים של הלקוחה דנה לוי לשנת 2025 מגיעים לתיקייה ${DEMO_FOLDER}.`,
  statement: `נכון ל-${GOOGLE_DRIVE_VERIFIED_LABEL}, חיבור Google Drive זמין ב-Formy ממסלול ${deliveryPlan} (Lite), כמו העלאת קבצים, ותת-תיקיות לפי תשובות ממסלול ${routingPlan} (Basic). שניהם כלולים גם ב-${LIMITS.trialDays} ימי הניסיון. הקבצים נשמרים רק בתיקייה ש-Formy יוצרת בעצמה ולא בתיקייה קיימת, עוברים קבצים בלבד ולא ה-PDF של התגובה, ומחיקה של תגובה ב-Formy לא מוחקת את העותק ב-Drive.`,
})

/** The short facts beside the opening answer. */
export const QUICK_FACTS = Object.freeze([
  { term: 'איפה מחברים', detail: `בעמוד הטופס, בלשונית ${L('forms.show.nav.integrations')}: ${L('forms.integrations.add_button')} ואז Google Drive` },
  { term: 'מה מגיע ל-Drive', detail: 'כל קובץ שהועלה בטופס, ותמונה של כל חתימה שצוירה בו. לא התשובות עצמן ולא ה-PDF' },
  { term: 'לאן', detail: `לתיקייה ש-Formy יוצרת ב${G('myDrive')} של חשבון Google שבחרתם, בשם שאתם נותנים לה` },
  { term: 'תת-תיקיות', detail: `עד ${LIMITS.levelsMax} רמות, מהתשובות בטופס, למשל לקוח ושנה. ממסלול ${routingPlan}` },
  { term: 'גישה ל-Drive', detail: 'רק לתיקיות ולקבצים ש-Formy יצרה. את שאר הקבצים שלכם היא לא רואה' },
  { term: 'מי שממלא', detail: 'לא צריך חשבון Google ולא מתחבר' },
  { term: 'מסלול', detail: `ממסלול ${deliveryPlan}; תת-תיקיות ממסלול ${routingPlan}. בחינמי אין העלאת קבצים` },
])

export const SECTION_NAV_BY_SWITCH = Object.freeze([
  { id: 'what', label: 'מה מגיע ל-Drive' },
  { id: 'howto', label: 'איך מחברים' },
  { id: 'folders', label: 'תיקייה לכל לקוח' },
  needs('sheetsDriveLinks', { id: 'sheets', label: 'יחד עם Google Sheets' }),
  { id: 'after', label: 'אחרי כל תגובה' },
  { id: 'privacy', label: 'הרשאות ופרטיות' },
  { id: 'uses', label: 'דוגמאות' },
  { id: 'built-templates', label: 'תבניות' },
  { id: 'limits', label: 'מגבלות ומסלולים' },
  { id: 'not', label: 'מה זה לא עושה' },
  { id: 'compare', label: 'בכלים אחרים' },
  { id: 'faq', label: 'שאלות נפוצות' },
])
export const SECTION_NAV = forState(SECTION_NAV_BY_SWITCH)

export const WHAT_INTRO = 'החיבור מעביר ל-Drive קבצים, לא תשובות. כל קובץ מגיע בנפרד, בשם שהיה לו אצל מי שהעלה אותו, ולכן אפשר לפתוח אותו ב-Drive כמו כל קובץ אחר. מה עובר ומה לא:'

/** The table under "what": what a response carries, and whether it reaches Drive. */
export const WHAT_ROWS = Object.freeze([
  {
    item: `קובץ ששלחו בשדה ${C('קובץ')}`,
    drive: 'כן',
    detail: `כל קובץ בנפרד, גם כשהשדה מאפשר ${L('editor.field_options.allow_multiple_files')}. השם שלו נשמר, עד ${LIMITS.fileNameKeptChars} התווים הראשונים: רווחים הופכים למקפים, וסימנים כמו ? או # נמחקים. אחרי השם Formy מוסיפה קו תחתון וקוד ייחודי, כך שקבצים בשם זהה לא דורסים זה את זה.`,
  },
  {
    item: `חתימה שצוירה בשדה ${C('חתימה')}`,
    drive: 'כן',
    detail: 'כקובץ תמונה, ששמו מתחיל ב-sign_. זו תמונת החתימה בלבד, בלי המסמך שנחתם.',
  },
  {
    item: 'התשובות עצמן: שמות, טלפונים, בחירות',
    drive: 'לא',
    detail: 'לגיליון, בחיבור Google Sheets. אפשר להפעיל את שני החיבורים על אותו טופס.',
  },
  {
    item: 'ה-PDF של התגובה, או המסמך החתום',
    drive: 'לא',
    detail: 'מורידים אותו מהתגובה ב-Formy, או מצרפים אותו להתראת המייל.',
  },
  {
    item: 'חתימות שמשתתפים אחרים מוסיפים אחר כך, בסבב חתימות',
    drive: 'לא',
    detail: 'ל-Drive עובר מה שהיה בתגובה כשנשלחה.',
  },
  {
    item: 'תגובה חלקית, שנשמרה באמצע המילוי',
    drive: 'עדיין לא',
    detail: 'הקבצים עוברים כשהתגובה נשלחת במלואה.',
  },
  {
    item: 'תגובות שהגיעו לפני שחיברתם את Drive',
    drive: 'לא',
    detail: `החיבור עובד על תגובות חדשות. את הקבצים של תגובות ישנות מורידים מ-Formy בייצוא התגובות, ב${L('editor.export.formats.attachments_zip')}.`,
  },
])

/**
 * The setup as an overview (docs/seo/integration-intent-ownership.md: the
 * buyer page says what and why, the help article says how). Every button,
 * the date-part choice, the run conditions and what to do when a file does
 * not arrive live in /help/connect-google-drive, which the section links.
 */
export const SETUP_STEPS = Object.freeze([
  {
    name: 'מוסיפים לטופס שדה קובץ או חתימה',
    text: `Drive מקבל קבצים בלבד: מה שמועלה בשדה ${C('קובץ')} ואת התמונה של חתימה שצוירה בשדה ${C('חתימה')}. בטופס בלי שדה כזה מסך החיבור מציג ${L('integrations.google_drive.needs_file_field_title')}. העלאת קבצים זמינה ממסלול ${deliveryPlan}.`,
  },
  {
    name: `מוסיפים את Google Drive בלשונית ${L('forms.show.nav.integrations')}`,
    text: `בעמוד הטופס לוחצים ${L('forms.integrations.add_button')}, בוחרים Google Drive (ממסלול ${deliveryPlan}) בקבוצה ${C('מסדי נתונים')} ומחברים חשבון Google ב${L('integrations.google_drive.account')}. Formy מבקשת גישה רק לקבצים שהיא עצמה יוצרת.`,
  },
  {
    name: 'קובעים לאן הקבצים מגיעים',
    text: `נותנים שם ל${L('integrations.google_drive.root_folder')}, התיקייה ש-Formy יוצרת ב-Drive. ממסלול ${routingPlan} בונים ב${L('integrations.google_drive.folder_path')} תיקייה לכל לקוח, שנה או חודש מתוך התשובות בטופס.`,
  },
  {
    name: 'שומרים ובודקים עם קובץ אמיתי',
    text: `לוחצים ${L('common.save')}, שולחים את הטופס עם קובץ לדוגמה ופותחים בכרטיס החיבור את ${L('integrations.card.events')}. שם מופיעה התיקייה שאליה הגיעו הקבצים, למשל ״${HISTORY_SAVED_LINE}״.`,
  },
])

export const SETUP_NOTES = Object.freeze([
  `אותו טופס יכול לשמור לכמה חיבורי Drive, למשל לשני חשבונות Google שונים. כל חיבור מקבל ${L('integrations.google_drive.root_folder')} ותנאים משלו.`,
  `שכפול טופס לא משכפל את חיבור Drive. בטופס החדש מחברים אותו מחדש.`,
  'בכל צוות, החיבור משתמש בחשבון Google של מי שהגדיר אותו, וכל אחד רואה ברשימה רק את החשבונות שהוא חיבר.',
])

export const FOLDERS_INTRO = `בשדה ${L('integrations.google_drive.folder_path')} כותבים נתיב, ממש כמו נתיב של תיקיות במחשב: כל / פותח רמה. כל רמה היא תשובה מהטופס, טקסט קבוע, או שילוב שלהם. Formy מוצאת את התיקייה לפי השם שלה בתוך התיקייה שמעליה, ויוצרת אותה רק כשהיא עוד לא קיימת. כך לקוחה ששולחת מסמכים שלוש פעמים מוצאת את שלושתם באותה תיקייה, ולא בשלוש תיקיות באותו שם.`

/**
 * Worked examples: a form (a gallery template where there is one), the root
 * folder, the path as the field picker shows it, and the folder one response
 * lands in. The test checks each template's fields exist under these names.
 */
export const FOLDER_EXAMPLES = Object.freeze([
  {
    id: 'accountant',
    who: 'משרד רואה חשבון',
    template: null,
    form: DEMO_FORM.title,
    root: DEMO_FORM.root,
    path: [{ field: 'שם הלקוח' }, { field: 'שנת המס' }],
    answers: 'שם הלקוח: דנה לוי. שנת המס: 2025',
    result: DEMO_FOLDER,
  },
  {
    id: 'field-work',
    who: 'צוות עבודה בשטח',
    template: 'work-log-form-template',
    form: 'יומן עבודה דיגיטלי',
    root: 'יומני עבודה',
    path: [{ field: 'אתר, פרויקט או לקוח' }, { field: 'תאריך', part: 'year' }, { field: 'תאריך', part: 'month' }],
    answers: 'אתר: בניין הרצל 12. תאריך: 14 ביולי 2026',
    // Folder names, first folder first, joined as every path on the page is. The page renders
    // the path in <bdi>, so it reads right to left like Drive's Hebrew breadcrumbs.
    result: ['יומני עבודה', 'בניין הרצל 12', '2026', '07'].join(' / '),
  },
  {
    id: 'rentals',
    who: 'ניהול נכסים',
    template: 'rental-agreement-form-template',
    form: 'חוזה שכירות',
    root: 'חוזי שכירות',
    path: [{ field: 'כתובת הנכס המושכר' }],
    answers: 'כתובת הנכס: הרצל 12/3, חיפה',
    result: 'חוזי שכירות / הרצל 12 3, חיפה',
  },
  {
    id: 'hiring',
    who: 'גיוס עובדים',
    template: 'job-application-form-template',
    form: 'טופס מועמדות לעבודה',
    root: 'מועמדים',
    path: [{ field: 'לאיזה תפקיד אתם מגישים מועמדות?' }],
    answers: 'תפקיד: רכזת גיוס',
    result: 'מועמדים / רכזת גיוס',
  },
])

const PART_NAMES = Object.freeze({ year: UI_LABELS['mention.date_part_year'], month: UI_LABELS['mention.date_part_month'] })

/** A path the way the page prints it: field names in braces, date parts named. */
export const pathText = (path) => path
  .map((level) => `{${level.field}${level.part ? `: ${PART_NAMES[level.part]}` : ''}}`)
  .join('/')

export const FOLDER_RULES = Object.freeze([
  `תשובה ריקה הופכת לתיקייה בשם ״${EMPTY_FOLDER_NAME}״, ולא נעלמת. אילו הרמה הייתה נשמטת, הקבצים היו עוברים לתיקייה של מישהו אחר.`,
  'קו נטוי בתוך תשובה לא פותח רמה חדשה: הוא הופך לרווח, כמו בכתובת הרצל 12/3 בדוגמה. רק הקווים הנטויים שאתם כתבתם בנתיב יוצרים רמות.',
  'תווים שמחשבים לא מקבלים בשם של תיקייה, כמו \\ : * ? " < > |, מוחלפים ברווח, ונקודות ורווחים בתחילת השם ובסופו נמחקים. כך התיקייה נשארת תקינה גם כשמסנכרנים את Drive למחשב.',
  `שם של כל תיקייה מוגבל ל-${LIMITS.levelNameMaxChars} תווים, והנתיב ל-${LIMITS.levelsMax} רמות. רמות נוספות לא נוצרות, והקבצים נשמרים ברמה החמישית.`,
  `תאריך מלא יוצר תיקייה לכל יום. בוחרים ${L('mention.date_part_year')} כדי לקבל 2026, או ${L('mention.date_part_month')} כדי לקבל 07, בשתי ספרות, כך שהחודשים ממוינים נכון ב-Drive.`,
  'גם שדה מוסתר יכול לתת שם לתיקייה, למשל מספר לקוח שמגיע בקישור אישי שהכנתם מראש.',
  `שינוי השם של ${L('integrations.google_drive.root_folder')} בהגדרות ב-Formy פותח תיקייה חדשה בשם החדש. שינוי שם או הזזה של התיקייה ב-Drive לא משנים את המקום שאליו הקבצים מגיעים. תת-תיקיות, לעומת זאת, Formy מזהה לפי השם, ולכן תת-תיקייה ששיניתם את שמה תיווצר שוב בפעם הבאה.`,
])

export const SHEETS_INTRO = `כשהטופס מחובר גם ל-Google Sheets, בעמודה של הקבצים יש קישור לכל קובץ. בהגדרות של חיבור Sheets, בחלק ${L('integrations.google_sheets.file_links_title')}, השאלה ${L('integrations.google_sheets.file_links_label')} קובעת לאן הוא מוביל: ${L('integrations.google_sheets.file_links_formy')}, ${L('integrations.google_sheets.file_links_drive_file')} או ${L('integrations.google_sheets.file_links_drive_folder')}. כך מי שעובד מהגיליון פותח את העותק ב-Drive, בלי להיכנס ל-Formy.`

export const SHEETS_POINTS = Object.freeze([
  `בשתי האפשרויות של Drive בוחרים ${L('integrations.google_sheets.drive_source_label')} של אותו טופס. מתחת לבחירה מופיעים החשבון, תיקיית השורש והמיון לתיקיות של החיבור שבחרתם.`,
  `בברירת המחדל, ${L('integrations.google_sheets.file_links_formy')}, הקישור בגיליון פג אחרי ${LIMITS.formyLinkHours} שעות, ומנהל סביבת העבודה יכול להאריך אותו עד ${LIMITS.formyLinkMaxDays} ימים. קישור לעותק ב-Drive לא פג: מי שיש לו גישה לקובץ ב-Google פותח אותו כל עוד הקובץ נמצא שם.`,
  `השורה נכנסת לגיליון רק אחרי שהקבצים שלה הגיעו ל-Drive ונבדקו שם, ובינתיים מופיע בהגדרות ${L('integrations.google_sheets.file_links_waiting_title')}. אם ההעברה לא הושלמה, השורה מחכה עם הודעה, ו-Formy לא מחליפה בשקט את הקישור בקישור לקובץ ב-Formy.`,
  `${UI_LABELS['integrations.google_sheets.file_links_future_help']} ${UI_LABELS['integrations.google_sheets.file_links_permissions_help']}`,
  `בקישור לתיקייה: ${UI_LABELS['integrations.google_sheets.file_links_folder_help']}`,
  `זה עובד גם בגיליון שבו כל פריט מרשימת פריטים (ממסלול בייסיק) נכתב בשורה משלו. קובץ שמשותף לכמה שורות כאלה מועלה ל-Drive פעם אחת.`,
  `Google Sheets כלול בכל המסלולים, אבל קישור ל-Drive צריך חיבור Drive פעיל באותו טופס, ולכן מסלול ${deliveryPlan} ומעלה.`,
])

export const AFTER_INTRO = 'מי שממלא את הטופס לא מחכה ל-Drive: עמוד התודה מופיע כרגיל, וההעברה רצה ברקע אחרי שהתגובה נשמרה. מה שקורה בה נרשם בכרטיס החיבור.'

const RETRY_TEXT = `אחרי דקה, אחרי ${LIMITS.retryMinutes[1]} דקות ואחרי ${LIMITS.retryMinutes[2]} דקות`

export const AFTER_POINTS_BY_SWITCH = Object.freeze([
  'Formy מוצאת או יוצרת כל תיקייה בנתיב, ומעלה את הקבצים לתיקייה האחרונה, אחד אחד, בסדר שבו הם הופיעו בטופס.',
  needs('verifiedCopies', 'אחרי כל קובץ, Formy בודקת ב-Drive שהוא נמצא בתיקייה הנכונה, באותו גודל ובאותו תוכן בדיוק, ורק אז רושמת שהוא נשמר. העותק נשמר כקובץ רגיל, בלי המרה למסמך Google.'),
  needs('verifiedCopies', `בתקלה זמנית אצל Google, כמו עומס או נפילת רשת, Formy מנסה שוב ${RETRY_TEXT}. ניסיון חוזר לא יוצר עותק כפול של אותו קובץ, גם כשלא ברור אם הניסיון הקודם הצליח.`),
  'כש-Google מסרבת לקבל קובץ, למשל כשהאחסון בחשבון מלא או שהגישה של Formy הוסרה, ההעברה נרשמת ככישלון. התגובה והקבצים נשארים ב-Formy, ואפשר להוריד אותם מהתגובה.',
  `אין כפתור ששולח שוב תגובה ל-Drive. קובץ שלא הגיע מורידים מהתגובה ב-Formy, או את כל הקבצים יחד ב${L('editor.export.formats.attachments_zip')}.`,
  needs('verifiedCopies', 'כשתגובה נערכת והתשובות בה משתנות, Formy שולחת את הקבצים שלה שוב, כעותקים חדשים, לתיקייה שמתאימה לתשובות החדשות. העותקים הקודמים נשארים ב-Drive. שליחה חוזרת של אותן תשובות בדיוק לא יוצרת עותק נוסף.'),
  `אחרי מעבר ממסלול ${routingPlan} למסלול ${deliveryPlan}, הקבצים ממשיכים להגיע, אבל לתיקיית השורש בלבד, וכך גם כתוב ב${L('integrations.card.events')}.`,
])
export const AFTER_POINTS = forState(AFTER_POINTS_BY_SWITCH)

/**
 * What the connection's history says, line by line (he.json
 * integrations.events.*). A partial copy reports how many files of how many.
 */
export const HISTORY_ROWS_BY_SWITCH = Object.freeze([
  { status: UI_LABELS['integrations.events.status_success'], message: HISTORY_SAVED_LINE, when: 'כל הקבצים הגיעו. אחרי הנקודתיים: התיקייה שאליה הגיעו.' },
  { status: UI_LABELS['integrations.events.status_success'], message: UI_LABELS['integrations.events.reasons.drive_folder_routing_unavailable'], when: `הקבצים הגיעו, אבל המסלול לא כולל תת-תיקיות.` },
  { status: UI_LABELS['integrations.events.status_skipped'], message: UI_LABELS['integrations.events.reasons.no_files_submitted'], when: 'נשלחה תגובה בלי קובץ.' },
  { status: UI_LABELS['integrations.events.status_skipped'], message: UI_LABELS['integrations.events.reasons.conditions_not_met'], when: `התגובה לא עמדה בתנאי שקבעתם ב${L('integrations.logic.heading')}.` },
  needs('verifiedCopies', { status: UI_LABELS['integrations.events.status_error'], message: UI_LABELS['integrations.events.reasons.drive_files_missing'], when: 'הקובץ נמחק מ-Formy לפני שהועבר.' }),
  needs('verifiedCopies', { status: UI_LABELS['integrations.events.status_error'], message: UI_LABELS['integrations.events.messages.error'], when: 'Google סירבה, או שהניסיונות החוזרים נגמרו. בפרטים הטכניים כתובה הסיבה.' }),
])
export const HISTORY_ROWS = forState(HISTORY_ROWS_BY_SWITCH)

/** Google's own pages, read on the verification date. */
export const GOOGLE_SOURCES = Object.freeze({
  scopes: { label: 'Google: הרשאות של Drive API', url: 'https://developers.google.com/workspace/drive/api/guides/api-specific-auth', edition: 'עודכן ב-3 בספטמבר 2026' },
  storage: { label: 'Google: איך משתמשים בנפח האחסון בחשבון Google', url: 'https://support.google.com/drive/answer/9312312?hl=iw' },
  fullStorage: { label: 'Google: איך מנהלים את האחסון ב-Drive, ב-Gmail וב-Photos', url: 'https://support.google.com/drive/answer/6374270?hl=iw' },
  connections: { label: 'Google: איך מנהלים את הקישורים בין חשבון Google לבין אפליקציות של מפתחים אחרים', url: 'https://support.google.com/accounts/answer/13533235?hl=iw' },
  workspaceAdmin: { label: 'Google Workspace: Control which apps access Google Workspace data', url: 'https://support.google.com/a/answer/7281227?hl=en' },
  myDrive: { label: 'Google Drive: איך משתמשים ב-Google Drive', url: 'https://support.google.com/drive/answer/2424384?hl=iw' },
  formsUpload: { label: 'Google Forms: סוגי השאלות בטופס', url: 'https://support.google.com/docs/answer/7322334?hl=iw' },
  appsScript: { label: 'Google Apps Script: Upload files to Google Drive from Google Forms', url: 'https://developers.google.com/apps-script/samples/automations/upload-files', edition: 'עודכן ב-7 באוקטובר 2026' },
})

/** The Google pages the privacy section cites, in its order. */
export const PRIVACY_SOURCES = Object.freeze(['scopes', 'storage', 'fullStorage', 'connections', 'workspaceAdmin', 'myDrive'].map((key) => GOOGLE_SOURCES[key]))

export const PRIVACY_INTRO = 'החיבור מבקש מ-Google את ההרשאה המצומצמת ביותר שמאפשרת לו לעבוד, והקבצים נשארים שלכם, בחשבון שלכם.'

export const PRIVACY_POINTS = Object.freeze([
  'Formy מבקשת את ההרשאה drive.file. לפי התיעוד של Google, היא מאפשרת לאפליקציה ליצור קבצים חדשים ולשנות רק קבצים שנפתחו בה או ששיתפתם איתה, ו-Google מסווגת אותה כהרשאה שאינה רגישה. Formy לא מבקשת את ההרשאה drive, שמאפשרת לראות ולנהל את כל הקבצים.',
  'בפועל Formy רואה רק את התיקיות ואת הקבצים שהיא עצמה יצרה. היא לא קוראת את שאר ה-Drive, ולכן גם לא יכולה לשמור לתיקייה שכבר הייתה לכם.',
  'מלבד drive.file, החיבור מבקש רק את השם, כתובת המייל ותמונת הפרופיל של החשבון (openid, profile, email).',
  'הקבצים נוצרים בחשבון שחיברתם, שייכים לו ונספרים בנפח האחסון שלו. לפי Google, כל חשבון Google מגיע עם עד 15GB, משותפים ל-Gmail, ל-Drive ול-Photos, וכשהאחסון מלא אי אפשר להעלות ל-Drive קבצים חדשים.',
  'Formy לא משתפת את התיקייה עם אף אחד ולא משנה הרשאות שיתוף. מי שצריך גישה מקבל אותה מכם, ב-Drive.',
  'העותק ב-Drive לא מחליף את הקובץ ב-Formy: הקובץ נשאר גם בתגובה ונספר בנפח האחסון של המסלול.',
  `מחיקה ב-Formy, של תגובה, של טופס או ב${L('editor.form_settings.submission.retention_toggle')}, לא מוחקת את העותקים ב-Drive. כשצריך למחוק מידע של אדם לגמרי, מוחקים גם את הקבצים שלו ב-Drive. ובכיוון ההפוך, מחיקת קובץ ב-Drive לא משנה דבר ב-Formy.`,
  `מנתקים בשני מקומות: ב-Formy, בהגדרות החשבון, בלשונית ${C('חיבורים')}, וב-Google, בדף האפליקציות המקושרות לחשבון. אחרי ניתוק Formy לא יכולה להעלות קבצים חדשים, והקבצים שכבר הועלו נשארים ב-Drive.`,
  'חשבון Google Workspace של העסק עובד כמו חשבון פרטי. מנהל המערכת בארגון יכול לחסום אפליקציות חיצוניות, ואז צריך את האישור שלו לפני החיבור.',
  'כשחבר הצוות שחיבר את חשבון Google עוזב את סביבת העבודה, Formy כבר לא יכולה להשתמש בחשבון שלו, וההעברות נעצרות. מישהו אחר מגדיר חיבור חדש עם החשבון שלו.',
])

/** Four uses, each with what to set and where it stops. */
export const USE_CASES = Object.freeze([
  {
    id: 'accountant',
    title: 'מסמכים לדוח השנתי, תיקייה לכל לקוח',
    who: 'רואי חשבון, יועצי מס ומנהלי חשבונות',
    setup: `טופס עם ${C('קובץ')} למסמכים. ${L('integrations.google_drive.root_folder')}: מסמכי לקוחות. נתיב: ${pathText(FOLDER_EXAMPLES[0].path)}.`,
    limits: 'Formy לא קוראת את המסמכים ולא בודקת שהם הנכונים. לקוח ששולח שוב, עם אותו שם ואותה שנה, מוסיף קבצים לאותה תיקייה.',
  },
  {
    id: 'field-work',
    title: 'תמונות מהשטח, לפי אתר וחודש',
    who: 'קבלנים, טכנאים, מדבירים וצוותי תחזוקה',
    setup: `תבנית יומן העבודה. ${L('integrations.google_drive.root_folder')}: יומני עבודה. נתיב: ${pathText(FOLDER_EXAMPLES[1].path)}.`,
    limits: 'תמונה גדולה ממגבלת המסלול לא עולה בטופס מלכתחילה. החתימה שבסוף היומן מגיעה כתמונה נפרדת לאותה תיקייה.',
  },
  {
    id: 'rentals',
    title: 'מסמכים של שוכרים, לפי כתובת הנכס',
    who: 'מתווכים, מנהלי נכסים ומשרדי עורכי דין',
    setup: `תבנית חוזה השכירות, עם שדה המסמכים המצורפים שבה. נתיב: ${pathText(FOLDER_EXAMPLES[2].path)}.`,
    limits: 'החוזה החתום עצמו, כ-PDF, לא עובר ל-Drive, וגם לא חתימות שמתווספות בהמשך בסבב חתימות. מורידים אותו מהתגובה ב-Formy.',
  },
  {
    id: 'hiring',
    title: 'קורות חיים, לפי משרה',
    who: 'מגייסים ומחלקות משאבי אנוש',
    setup: `תבנית טופס המועמדות. נתיב: ${pathText(FOLDER_EXAMPLES[3].path)}. אפשר להוסיף את שם המועמד כרמה נוספת.`,
    limits: 'שני מועמדים ששולחים קובץ בשם קורות חיים.pdf לא דורסים זה את זה, כי לכל קובץ נוסף קוד ייחודי. מי שמקבל גישה לתיקייה רואה את כל המועמדים שבה.',
  },
])

/** The templates the use cases name, linked from them, and left out of the template list below. */
export const USE_CASE_TEMPLATES = Object.freeze(FOLDER_EXAMPLES.filter((example) => example.template).map((example) => example.template))

export const TEMPLATES_TITLE = 'תבניות שכבר אוספות קבצים, מוכנות לחיבור Drive'
export const TEMPLATES_INTRO = `בכל אחת מהתבניות האלה יש שדה להעלאת קבצים בתוך הטופס. בוחרים תבנית, מחברים Google Drive, וכל קובץ שיגיע בה יישמר בתיקייה שלכם. העלאת קבצים זמינה ממסלול ${deliveryPlan}. ליד כל תבנית כתוב שם השדה, כפי שהוא בטופס.`

export const TRIAL_NOTE = `בתקופת הניסיון של ${LIMITS.trialDays} יום, במסלול ${routingPlan}, גם החיבור ל-Drive וגם תת-התיקיות כלולים.`

export const LIMIT_ROWS_BY_SWITCH = Object.freeze([
  { limit: L('integrations.google_drive.root_folder'), value: `שם עד ${LIMITS.rootNameMaxChars} תווים. שדה ריק: שם הטופס. נוצרת ב${G('myDrive')} של החשבון המחובר` },
  { limit: 'רמות של תת-תיקיות', value: `עד ${LIMITS.levelsMax}` },
  { limit: 'שם של כל תיקייה', value: `עד ${LIMITS.levelNameMaxChars} תווים` },
  { limit: `הנתיב ב${L('integrations.google_drive.folder_path')}`, value: `עד ${LIMITS.pathMaxChars} תווים של טקסט` },
  { limit: 'תשובה ריקה', value: `תיקייה בשם ״${EMPTY_FOLDER_NAME}״` },
  { limit: 'שם הקובץ ב-Drive', value: `השם המקורי, עד ${LIMITS.fileNameKeptChars} תווים, ואחריו קו תחתון וקוד ייחודי. חתימה: sign_ וקוד` },
  { limit: 'גודל קובץ', value: `לפי המסלול: ${FILE_SIZE_BY_PLAN}. אפשר להגביל בכל שדה ב${L('editor.field_options.max_file_size')}` },
  { limit: 'סוגי קבצים', value: `כל סוג חוץ מקובצי HTML ו-XML, אלא אם הגבלתם בשדה, ב${L('editor.field_options.allowed_file_types')}` },
  needs('verifiedCopies', { limit: 'ניסיונות חוזרים בתקלה זמנית', value: `${LIMITS.retries}: ${RETRY_TEXT}` }),
  { limit: 'תגובות שהגיעו לפני החיבור', value: 'לא מועתקות' },
])
export const LIMIT_ROWS = forState(LIMIT_ROWS_BY_SWITCH)

export const NOT_SUPPORTED = Object.freeze([
  `אי אפשר לבחור תיקייה קיימת ב-Drive, כי Formy לא מבקשת גישה לקבצים שהיא לא יצרה. גם ${G('sharedDrive')} אי אפשר לבחור כיעד: Formy יוצרת את תיקיית השורש ב${G('myDrive')} של החשבון שחיברתם.`,
  'Formy לא שולחת ל-Drive את התשובות, את ה-PDF של התגובה או את המסמך החתום. רק קבצים ותמונות של חתימות.',
  'אי אפשר לקבוע שם לקבצים או להוסיף להם קידומת מהתשובות: כל קובץ נשמר בשם שהיה לו, עם הקוד הייחודי. לסדר לפי לקוח יש את התיקיות.',
  'Formy לא מוחקת ולא מעדכנת קבצים ב-Drive: מחיקה ב-Formy משאירה את העותק שם.',
  'אין סנכרון בחזרה: קובץ שמוחקים, מעבירים או משנים ב-Drive לא משתנה ב-Formy.',
  'אין העתקה בדיעבד של תגובות שהגיעו לפני החיבור, ואין כפתור ששולח שוב תגובה ל-Drive.',
  'Formy לא משתפת את התיקייה ולא שולחת הודעה כשמגיע קובץ חדש. בשביל הודעה יש התראת מייל על כל תגובה.',
  'בחינמי אין העלאת קבצים בטופס, ולכן גם אין חיבור ל-Drive.',
])

/**
 * Other tools, from their own documentation, read on the verification date.
 * Each cell says only what the vendor's cited page states; "לא מתואר" means
 * the pages cited do not describe it, not that the tool cannot do it.
 */
export const COMPARISON_READ_AT = GOOGLE_DRIVE_VERIFIED_AT
export const COMPARISON_NOTE = `כל שורה אומרת רק מה שכתוב בתיעוד של הכלי עצמו, כפי שנקרא ב-${GOOGLE_DRIVE_VERIFIED_LABEL}. ״לא מתואר״ פירושו שהדפים שמצוטטים לא מתארים את זה, ולא בהכרח שהכלי לא יודע לעשות את זה.`

export const COMPARISON_ROWS = Object.freeze([
  {
    tool: 'Formy',
    respondents: 'לא צריך חשבון ולא מתחבר',
    destination: `תיקייה ש-Formy יוצרת ב-Drive שלכם, ממסלול ${deliveryPlan}. אי אפשר לבחור תיקייה קיימת`,
    folders: `תת-תיקיות מתוך התשובות, עד ${LIMITS.levelsMax} רמות, ממסלול ${routingPlan}`,
    pdf: 'לא. רק קבצים ותמונות של חתימות',
    sources: [],
  },
  {
    tool: 'Google Forms',
    respondents: 'בשאלת העלאת קבצים, כן: לפי Google, המשיבים צריכים להיכנס לחשבון Google',
    destination: `תיקייה חדשה ב-Drive של בעלי הטופס. השאלה לא זמינה כשהטופס שמור ב${G('sharedDrive')}`,
    folders: 'לא בטופס עצמו. Google מפרסמת דוגמת Apps Script שמעבירה את הקבצים לתת-תיקייה שהמשיב בוחר',
    pdf: 'לא מתואר',
    sources: [
      { label: 'סוגי השאלות בטופס', url: 'https://support.google.com/docs/answer/7322334?hl=iw' },
      { label: 'Upload files to Google Drive from Google Forms', url: 'https://developers.google.com/apps-script/samples/automations/upload-files' },
    ],
  },
  {
    tool: 'Jotform',
    respondents: 'לא מתואר בדף החיבור',
    destination: 'תיקייה בשם שקובעים ב-Folder Name',
    folders: 'Create Subfolders for Submissions: תת-תיקייה לכל הגשה',
    pdf: 'כן: Send Submission PDFs to Google Drive',
    sources: [
      { label: 'How to integrate your form with Google Drive', url: 'https://www.jotform.com/help/192-how-to-integrate-your-form-with-google-drive/' },
    ],
  },
  {
    tool: 'Typeform',
    respondents: 'לא מתואר. בעל הטופס צריך חשבון Typeform בתשלום',
    destination: 'תיקייה שבוחרים מתוך ה-Drive. עד 10MB לקובץ',
    folders: 'לא: כל הקבצים לתיקייה אחת. לתיקייה לכל משיב Typeform מפנה ל-Zapier',
    pdf: 'לא מתואר',
    sources: [
      { label: 'Send file uploads to Google Drive', url: 'https://help.typeform.com/hc/en-us/articles/15140580112020-Send-file-uploads-to-Google-Drive' },
    ],
  },
  {
    tool: 'Fillout',
    respondents: 'לא מתואר בדף החיבור',
    destination: 'תיקייה שבוחרים ב-Drive',
    folders: 'Custom subfolder and file name: תת-תיקייה ושם קובץ מתוך שדות',
    pdf: 'לא מתואר',
    sources: [
      { label: 'Upload files to Google Drive with a form', url: 'https://www.fillout.com/help/google-drive' },
    ],
  },
  {
    tool: 'Tally',
    respondents: 'לא צריך להתחבר ולא צריך חשבון Google',
    destination: 'הקבצים נשמרים ב-Tally ונפתחים מלשונית Submissions. חיבור ל-Google Drive לא מתואר',
    folders: 'לא מתואר',
    pdf: 'לא מתואר',
    sources: [
      { label: 'File upload forms', url: 'https://tally.so/help/file-uploads' },
    ],
  },
])

export const FAQ_ITEMS_BY_SWITCH = Object.freeze([
  {
    question: 'מי שממלא את הטופס צריך חשבון Google כדי להעלות קובץ?',
    answer: `לא. טופס של Formy לא מבקש ממי שממלא להתחבר לשום חשבון, וזה נכון גם כשהקבצים נשמרים ב-Google Drive. חשבון Google צריך רק בעל הטופס, כדי לחבר את Drive (ממסלול ${deliveryPlan}). ב-Google Forms, לעומת זאת, Google כותבת שבשאלת העלאת קבצים המשיבים צריכים להיכנס לחשבון Google.`,
  },
  {
    question: 'אפשר לעשות את זה גם ב-Google Forms?',
    answer: `ב-Google Forms הקבצים נשמרים בתיקייה חדשה ב-Drive של בעלי הטופס, והמשיבים צריכים להיכנס לחשבון Google. לתיקייה לכל לקוח צריך קוד: Google מפרסמת דוגמת Apps Script שמעבירה את הקבצים לתת-תיקייה אחרי השליחה. ב-Formy זו הגדרה בחיבור, ממסלול ${routingPlan}, בלי קוד ובלי חשבון לממלאים.`,
  },
  {
    question: 'איפה בדיוק נשמרים הקבצים ב-Drive?',
    answer: `בתיקייה ש-Formy יוצרת ב${G('myDrive')} של חשבון Google שחיברתם, בשם שנתתם ב${L('integrations.google_drive.root_folder')}, או בשם הטופס כשהשדה ריק. עם תת-תיקיות, כל קובץ נשמר בתיקייה של התשובות שלו, למשל ${DEMO_FOLDER}. החיבור ל-Drive זמין ממסלול ${deliveryPlan}, ותת-תיקיות ממסלול ${routingPlan}.`,
  },
  {
    question: 'אפשר לבחור תיקייה שכבר קיימת אצלי ב-Drive?',
    answer: `לא. Formy מבקשת מ-Google גישה רק לקבצים שהיא עצמה יוצרת, ולכן היא לא רואה את התיקיות הקיימות שלכם ויוצרת תיקייה חדשה. אחרי שהיא נוצרה, אפשר לשנות את שמה ולהזיז אותה ב-Drive, והקבצים הבאים ימשיכו להגיע אליה. החיבור ל-Drive זמין ממסלול ${deliveryPlan}.`,
  },
  {
    question: 'אפשר ליצור תיקייה נפרדת לכל לקוח?',
    answer: `כן, ממסלול ${routingPlan}. ב${L('integrations.google_drive.folder_path')} בוחרים את השדה של שם הלקוח, ואפשר להוסיף אחריו / ושדה נוסף, כמו שנה. Formy יוצרת את התיקייה של הלקוח בפעם הראשונה ומשתמשת בה בכל פעם שהוא שולח שוב.`,
  },
  {
    question: 'אילו קבצים עוברים ל-Drive?',
    answer: `כל קובץ ששלחו בשדה קובץ, ותמונה של כל חתימה שצוירה בטופס. התשובות עצמן לא עוברות ל-Drive, ולגיליון יש את החיבור ל-Google Sheets. החיבור ל-Drive זמין ממסלול ${deliveryPlan}.`,
  },
  {
    question: 'ה-PDF של התגובה או המסמך החתום נשמרים ב-Drive?',
    answer: `לא. ל-Drive (ממסלול ${deliveryPlan}) עוברים רק קבצים שהועלו ותמונות של חתימות. את ה-PDF מורידים מהתגובה ב-Formy, או מצרפים אותו להתראת המייל. גם חתימות שמשתתפים מוסיפים אחר כך, בסבב חתימות, לא עוברות ל-Drive.`,
  },
  {
    question: 'מה גודל הקובץ המרבי, ואילו סוגי קבצים אפשר?',
    answer: `לפי המסלול, לכל קובץ: ${FILE_SIZE_BY_PLAN}. בכל שדה אפשר להגביל את הגודל ואת סוגי הקבצים. מה שעולה בטופס עובר ל-Drive כמו שהוא.`,
  },
  {
    question: 'מה קורה לקבצים ב-Drive כשמוחקים תגובה ב-Formy?',
    answer: 'הם נשארים. Formy לא מוחקת קבצים ב-Drive, גם לא במחיקה אוטומטית של תגובות ישנות. כשצריך למחוק מידע לגמרי, מוחקים גם את העותק ב-Drive.',
  },
  needs('verifiedCopies', {
    question: 'ומה קורה כשעורכים תגובה?',
    answer: `כשהתשובות משתנות, Formy שולחת את הקבצים של התגובה שוב, כעותקים חדשים, לתיקייה שמתאימה לתשובות המעודכנות. העותקים הקודמים נשארים ב-Drive. שליחה חוזרת של אותן תשובות בדיוק לא יוצרת עותק נוסף. החיבור ל-Drive זמין ממסלול ${deliveryPlan}, ותת-תיקיות ממסלול ${routingPlan}.`,
  }),
  needs('verifiedCopies', {
    question: 'מה קורה אם ההעברה ל-Drive נכשלת?',
    answer: `בתקלה זמנית Formy מנסה שוב ${RETRY_TEXT}. כש-Google מסרבת, למשל כי האחסון מלא, ההעברה נרשמת ככישלון ב${L('integrations.card.events')}. התגובה והקבצים נשארים ב-Formy, ואפשר להוריד אותם משם. אין כפתור לשליחה חוזרת. החיבור ל-Drive זמין ממסלול ${deliveryPlan}.`,
  }),
  {
    question: 'איזה מסלול צריך?',
    answer: `חיבור Google Drive כלול ממסלול ${deliveryPlan}, כמו העלאת קבצים. תת-תיקיות לפי תשובות כלולות ממסלול ${routingPlan}. שניהם כלולים גם בניסיון של ${LIMITS.trialDays} יום. בחינמי אין העלאת קבצים, ולכן אין גם חיבור ל-Drive.`,
  },
  {
    question: 'מה Formy יכולה לראות ב-Drive שלי?',
    answer: 'רק את התיקיות ואת הקבצים שהיא יצרה. Formy מבקשת את ההרשאה drive.file, שלפי Google מוגבלת לקבצים שנוצרו באפליקציה או שנפתחו בה, ולא את ההרשאה שמאפשרת לראות את כל הקבצים.',
  },
  {
    question: 'אפשר לחבר חשבון Google Workspace של העסק?',
    answer: `כן, ממסלול ${deliveryPlan}, כמו חשבון פרטי. בחשבון ארגוני, מנהל המערכת יכול לחסום אפליקציות חיצוניות, ואז צריך לבקש ממנו לאשר את החיבור. הקבצים נשמרים בחשבון שחיברתם ונספרים באחסון שלו.`,
  },
  {
    question: 'אפשר לשמור לאחסון שיתופי (Shared drive) של הארגון?',
    answer: `לא כיעד שבוחרים ב-Formy: תיקיית השורש נוצרת ב${G('myDrive')} של החשבון שחיברתם. מסך החיבור אומר שאפשר להזיז אותה אחר כך והקבצים ימשיכו להגיע אליה. אם תעבירו אותה ל${G('sharedDrive')}, שלחו תגובת בדיקה עם קובץ וודאו ב${L('integrations.card.events')} שהוא הגיע. החיבור ל-Drive זמין ממסלול ${deliveryPlan}.`,
  },
  {
    question: 'מה קורה כשחבר הצוות שחיבר את Google עוזב?',
    answer: `החיבור משתמש בחשבון Google של מי שהגדיר אותו. כשהוא כבר לא בסביבת העבודה, Formy לא יכולה להשתמש בחשבון שלו וההעברות נעצרות. חבר צוות אחר מגדיר חיבור חדש, עם החשבון שלו. החיבור ל-Drive זמין ממסלול ${deliveryPlan}.`,
  },
  needs('sheetsDriveLinks', {
    question: 'אפשר שהקישור בגיליון Google Sheets יוביל לקובץ ב-Drive?',
    answer: `כן, ממסלול ${deliveryPlan}. בחיבור Sheets, ב${L('integrations.google_sheets.file_links_label')}, בוחרים ${L('integrations.google_sheets.file_links_drive_file')} או ${L('integrations.google_sheets.file_links_drive_folder')}, ואת חיבור ה-Drive של אותו טופס. השורה נכנסת לגיליון אחרי שהקבצים שלה הגיעו ל-Drive, וזה חל על תגובות חדשות בלבד. בניגוד לקישור לקובץ ב-Formy, שפג אחרי ${LIMITS.formyLinkHours} שעות כברירת מחדל, הקישור ל-Drive לא פג.`,
  }),
  {
    question: 'קבצים מתגובות שהגיעו לפני שחיברתי את Drive יועברו?',
    answer: `לא. החיבור עובד על תגובות שמגיעות אחרי שהוא נשמר. את הקבצים של תגובות קודמות מורידים מ-Formy בייצוא התגובות, ב${L('editor.export.formats.attachments_zip')}, עם תיקייה לכל תגובה, ומעלים ל-Drive בעצמכם.`,
  },
])
export const FAQ_ITEMS = forState(FAQ_ITEMS_BY_SWITCH)

/**
 * Related pages for the reader's next step. Internal paths only, each a live
 * page (the test resolves them).
 */
export const RELATED_LINKS = Object.freeze([
  { to: '/features/file-upload', label: 'שדה העלאת קבצים בטופס' },
  { to: '/features/google-sheets-integration', label: 'חיבור טופס ל-Google Sheets' },
  { to: '/features/responses-and-exports', label: 'ייצוא תגובות וקובץ ZIP של כל הקבצים' },
  { to: '/integrations', label: 'כל החיבורים של Formy' },
  { to: '/features/prefilled-links', label: 'קישור אישי לכל לקוח, עם פרטים מוכנים' },
  { to: '/guides/employee-onboarding', label: 'מדריך תהליך: מסמכי עובד חדש בתיקייה שלו ב-Drive' },
  { to: '/guides/field-inspection', label: 'מדריך תהליך: תמונות מביקורת בשטח בתיקייה של כל אתר' },
  { to: '/features/digital-signature', label: 'חתימה דיגיטלית בטופס' },
  { to: '/features/privacy-compliance', label: 'פרטיות ושמירת מידע בטפסים' },
])

/**
 * Real screenshots of the product, captured on 2026-10-17 between 01:52 and
 * 02:00 Israel time from a local run of Formy (the seo-geo-integration trunk
 * at 851056c7c, Chromium in Hebrew, 2x), under the coordinator's stack token,
 * with production's Drive switches and invented demo data: a form titled
 * ״העלאת מסמכים לדוח השנתי״ and a Google account row office@example.com that
 * was written into the local database only. No real Google account was
 * connected and no request reached Google's APIs. Metadata is stripped.
 * /img/** is cached as immutable, so new bytes need new file names. The
 * settings window is the page's hero and its primaryImageOfPage.
 */
export const SCREENSHOTS_CAPTURED_AT = '2026-10-17'

const SCREENSHOT_NOTE = 'צילום מסך מהמוצר בהרצה מקומית, עם נתונים בדויים.'

export const SCREENSHOTS = Object.freeze({
  settings: Object.freeze({
    webp: '/img/product/google-drive-folder-settings-he.webp',
    jpg: '/img/product/google-drive-folder-settings-he.jpg',
    width: 1200,
    height: 1329,
    alt: `חלון ההגדרות של חיבור Google Drive בטופס ב-Formy. תחת ${L('integrations.google_account.connected_label')} מופיע ${DEMO_FORM.account} עם סימן אישור. ב${L('integrations.google_drive.root_folder')} כתוב ${DEMO_FORM.root}, ומתחת ההסבר: Formy לא מבקשת גישה לשאר הקבצים שלכם, ולכן אי אפשר לבחור תיקייה קיימת. ב${L('integrations.google_drive.folder_path')} שני שדות מהטופס, שם הלקוח ושנת המס, עם קו נטוי ביניהם, ומתחת השורה ${L('integrations.google_drive.folder_preview')} ${DEMO_FORM.root}, [שם הלקוח], ${DEMO_FORM.exampleYear}. בתחתית ${L('integrations.logic.heading')} והכפתור ${L('common.save')}.`,
    caption: `החיבור כפי שהוא נראה בעורך: החשבון, תיקיית השורש, והנתיב שממיין כל תגובה לתיקייה של הלקוח ובתוכה תיקייה לשנה. השורה ${L('integrations.google_drive.folder_preview')} מראה את המבנה עם ערכים לדוגמה. ${SCREENSHOT_NOTE}`,
  }),
  sheets: Object.freeze({
    webp: '/img/product/google-drive-sheets-links-he.webp',
    jpg: '/img/product/google-drive-sheets-links-he.jpg',
    width: 1000,
    height: 743,
    alt: `החלק ${L('integrations.google_sheets.file_links_title')} בהגדרות של חיבור Google Sheets באותו טופס. ב${L('integrations.google_sheets.file_links_label')} נבחר ${L('integrations.google_sheets.file_links_drive_file')}, וב${L('integrations.google_sheets.drive_source_label')} נבחר חיבור ה-Drive של הטופס: החשבון ${DEMO_FORM.account}, תיקיית השורש ${DEMO_FORM.root} ומיון לתיקיות לפי שם הלקוח ושנת המס. מתחת שלושה הסברים: השינוי חל רק על תגובות חדשות, הרשאות השיתוף לא משתנות, והקישור לא מוחלף בקישור לפורמי כשההעברה לא הושלמה.`,
    caption: `בחיבור Sheets בוחרים שהקישור בגיליון יוביל לעותק ב-Drive, ומאיזה חיבור Drive. ${SCREENSHOT_NOTE}`,
  }),
  phone: Object.freeze({
    webp: '/img/product/google-drive-form-phone-he.webp',
    jpg: '/img/product/google-drive-form-phone-he.jpg',
    width: 640,
    height: 1067,
    alt: `הטופס כפי שהוא נפתח בטלפון, בלי כניסה לשום חשבון: השדות ${DEMO_FORM.fields.slice(0, 2).map((field) => `״${field}״`).join(' ו')}, השדה ״${DEMO_FORM.fields[2]}״ עם ״${CHOOSE_FILES_LINE}״ ו״${SIZE_LIMIT_LINE}״, והכפתור ״${DEMO_FORM.submit}״.`,
    caption: `מה רואה מי שממלא: שדה קבצים רגיל, בלי בקשה להתחבר ל-Google. מגבלת הגודל כאן היא ${DEMO_FORM.maxFileSizeMb}MB, כפי שנקבעה בשדה. ${SCREENSHOT_NOTE}`,
  }),
})
