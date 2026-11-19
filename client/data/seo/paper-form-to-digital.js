/**
 * @fileoverview /features/paper-form-to-digital: turning a form that already
 * exists, on paper, in a scan, a photo, a PDF or a Word, Excel or PowerPoint
 * file, into a new online Formy form built by the AI (SEO + GEO plan item #35).
 *
 * The page owns the "convert my existing form" intent (keyword-map cluster
 * `paper-form-digitization`). Neighbours, each linked from here: creating a
 * form from a description (/features/ai-form-builder), changing a form that
 * exists by chat (/features/ai-form-assistant), the step-by-step how-to
 * (/help/pdf-to-online-form), signing on the original PDF's own pages
 * (/features/digital-signature, /blog/how-to-sign-a-pdf), and bulk changes to
 * printable files (/features/document-studio).
 *
 * Until the deployment flag opens it, there is no converter a visitor can try
 * without an account. Every authoring AI route sits behind sign-in
 * (api/routes/api.php: `resolve.actor` + `auth.multi`); the guest converter
 * has its own routes and opens only with FORMY_GUEST_AI_ENABLED
 * (App\Service\AI\GuestAiAvailability::CAPABILITY_HANDOFF_READY = true since the go-live;
 * production /api/content/feature-flags `guest_ai` = {enabled:false, reason:
 * "disabled"}, read 2026-10-17). A "tool" that only works after signup would
 * be misleading functionality, so the page says so and its CTA is a real
 * signup that lands on the create screen.
 *
 * Sources, checked 2026-10-17 against production version 9db1b6fae (the
 * /api/content/feature-flags `version`, which is origin/main) and the code:
 *   - the flow: CreateMethodStep.vue (the "יש לי טופס קיים" row and its file
 *     picker), pages/forms/create/index.vue (chooseDocument hands the file to
 *     the composer), CreateFormAiComposer.vue (consumePendingDocuments uploads
 *     it and generates as soon as the upload settles), AiClarificationReview
 *     (the review screen), useAiModePreference.js (interactive by default,
 *     remembered in the browser), ai-generation-resume.js (a reload resumes);
 *   - what the AI is told: GenerateFormPrompt::attachmentGuidance (transcribe,
 *     keep wording, order and options, tables, required marks, illegible
 *     fields become clarifications), the system message (Hebrew only, no
 *     payment field), GenerateFormLogicPrompt (the second, optional logic
 *     pass), GeneratedFormCapabilities (an item list only where the plan has
 *     `repeatable_groups`), AiAttachmentMessage::TRUST_BOUNDARY_RULE;
 *   - formats and limits: useAiDocumentReader.js AI_DOCUMENT_ACCEPT,
 *     ValidatesFormDocuments, DocumentTextExtractors::formats(),
 *     ReadFormDocumentPrompt::SUPPORTED_*_MIMES, AiAttachmentTypes (15MB a
 *     file, 40MB a request, 10 files ceiling), plans.php
 *     `ai_attachments_per_request`, `ai_generations_per_month`,
 *     `fields_per_form`, services.php `document_reading.max_pages` (40,
 *     AI_DOCUMENT_MAX_PAGES unset in production), DocumentReadingPlan
 *     (a Word page is 3,000 characters), DocxTextExtractor /
 *     DocTextExtractor (text only, 120,000 characters), normalize-photo.js
 *     (HEIC converted in the browser, 2,000px long edge), FormPropertiesRule
 *     (a draft over the field cap saves; publishing is refused);
 *   - privacy: AiAttachmentStore (retainDocument/retain), infra/terraform
 *     service_common.tf AI_ATTACHMENT_RETENTION_DAYS=30, CleanAiAttachments
 *     (hourly; unclaimed uploads after 24 hours), /privacy-policy §7 and §13;
 *   - the archive import: BulkDocumentImportModal.vue on the dashboard,
 *     FormBulkImportController, AiImportDocumentsRequest (20 files an upload
 *     batch), FormDocumentConverter and ImportedFormCreator (a faithful
 *     conversion saved as a draft, no second AI pass);
 *   - the original-PDF alternative: manifest `document-signing-pdf`, the help
 *     article /help/pdf-to-online-form and the real screenshots of #25
 *     (data/seo/signature-screenshots.js);
 *   - other tools: each vendor's own page, read 2026-10-17 (COMPARISON_ROWS).
 *
 * Every number, plan, limit and interface label the page states lives in this
 * file, and test/unit/paper-form-to-digital-page.test.ts pins each one to the
 * code that makes it true.
 *
 * Brief and claims ledger: docs/seo/briefs/paper-form-to-digital/_batch-2026-10-17.md.
 * Author: Tomer Gal (CTO). Approval: approved by Tomer Gal (CTO) — standing
 * approval, 2026-10-16.
 */

import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix.js'
import { HELP_PLAN_NAMES, formatCount } from '../../lib/help/plans.js'

export const PAPER_FORM_PATH = '/features/paper-form-to-digital'

/**
 * The capabilities whose state the page's claims depend on (page provenance),
 * including the one it says the import never sets up (in-form payments).
 */
export const PAPER_FORM_CAPABILITIES = Object.freeze([
  'ai-chat-upload-document',
  'ai-form-generation',
  'templates',
  'publish-form',
  'conditional-logic',
  'repeatable-group',
  'calculated-fields',
  'file-upload',
  'signature-field',
  'signing-flow',
  'signed-documents-meter',
  'document-signing-pdf',
  'response-pdf',
  'plan-and-usage',
  'document-studio',
  'payment-field',
])

/**
 * The commit that added the page (d85e96e64, 2026-08-17; every push to main
 * deploys), and the day every fact below was last checked against production.
 */
export const PAPER_FORM_PUBLISHED_AT = '2026-08-17'
export const PAPER_FORM_VERIFIED_AT = '2026-11-15'
export const PAPER_FORM_VERIFIED_LABEL = '15 בנובמבר 2026'

/** The deployed version the facts were read from (`/api/content/feature-flags` `version`). */
export const PRODUCTION_VERSION_CHECKED = 'e4d7894e0'

/** The limits the page states, each pinned by the test to the code that enforces it. */
export const LIMITS = Object.freeze({
  fileMb: 15, // AiAttachmentTypes::MAX_KILOBYTES_PER_FILE and AiReadDocumentRequest::MAX_KILOBYTES (15360 KB)
  totalMb: 40, // AiAttachmentTypes::MAX_TOTAL_KILOBYTES (40960 KB)
  filesCeiling: 10, // AiAttachmentTypes::MAX_FILES_CEILING
  pagesPerRequest: 40, // services.php document_reading.max_pages (AI_DOCUMENT_MAX_PAGES unset in production)
  wordPageChars: 3000, // DocumentReadingPlan::TEXT_SEGMENT_CHARS
  wordMaxChars: 120000, // DocxTextExtractor::MAX_CHARACTERS and DocTextExtractor::MAX_CHARACTERS
  photoLongEdge: 2000, // normalize-photo.js MAX_IMAGE_EDGE
  attachmentRetentionDays: 30, // AI_ATTACHMENT_RETENTION_DAYS in infra/terraform/service_common.tf
  unsentUploadHours: 24, // CleanAiAttachments::RETENTION_HOURS
  bulkFilesPerUpload: 20, // AiImportDocumentsRequest::MAX_FILES and useBulkFormImport.js IMPORT_BATCH_SIZE
  bulkFilesPerDrop: 600, // useBulkFormImport.js IMPORT_MAX_FILES
  originalPdfMib: 10, // DocumentPdfGateway::MAX_SOURCE_BYTES and document-template.js DOCUMENT_MAX_BYTES
  originalPdfPages: 30, // DocumentPdfGateway::MAX_PAGES and DOCUMENT_MAX_PAGES
  originalPdfPlacements: 200, // document-template.js DOCUMENT_MAX_ZONES
})

/**
 * Interface labels the page quotes, keyed by their i18n path (or the block
 * type in client/data/blocks_types.json, as `block.<type>`). The page writes
 * them through this map so a label is spelled one way, and the test compares
 * each with its source.
 */
export const UI_LABELS = Object.freeze({
  'dashboard.forms.create_cta': 'טופס חדש',
  'forms.create.wizard.method_title': 'איך ניצור את הטופס שלכם?',
  'forms.create.wizard.document_label': 'יש לי טופס קיים',
  'forms.create.base.ai_generator': 'יצירה עם AI',
  'forms.create.base.blank_form': 'התחלה מטופס ריק',
  'forms.create.base.browse_templates': 'עיון בתבניות',
  'forms.create.ai.overlay_title': 'בונים את הטופס שלכם',
  'forms.create.ai.composer.title': 'מה הטופס צריך לאסוף?',
  'forms.create.ai.composer.document_shortcut': 'צירוף קבצים',
  'forms.create.ai.document.capture': 'צילום עכשיו',
  'forms.create.ai.generate': 'יצירת טופס',
  'forms.create.ai.mode.label': 'אם משהו לא ברור',
  'forms.create.ai.mode.interactive_label': 'לשאול אותי',
  'forms.create.ai.mode.automatic_label': 'להחליט בשבילי',
  'forms.create.ai.review.title': 'הטופס שלכם מוכן',
  'forms.create.ai.review.decisions_title': 'בחרנו בשבילכם',
  'forms.create.ai.review.skip': 'המשך בלי השינויים',
  'forms.create.ai.review.continue': 'המשך לטופס',
  'forms.create.ai.review.apply': 'עדכון והמשך',
  'editor.ai_chat.button': 'עוזר AI',
  'editor.field_panel.ai_lock_label': 'נעילה מפני שינויי AI',
  'editor.logic_overview.button': 'בדיקת לוגיקה',
  'editor.save.publish_form': 'פרסום טופס',
  'editor.settings_button': 'הגדרות',
  'editor.settings_modal.submission': 'שליחה ותגובות',
  'document_template.settings_title': 'טופס על גבי PDF מקורי',
  'document_template.add_document': 'צירוף PDF מקורי',
  'ai_quota.exhausted_title': 'נגמרו הודעות ה-AI לחודש הזה',
  'dashboard.import.trigger': 'ייבוא מסמכים',
  'dashboard.import.subtitle': 'העלאת אוסף הטפסים הקיים — כל מסמך הופך לטופס בטיוטה.',
  'dashboard.import.draft_hint': 'הטפסים נשמרו כטיוטות, כך שאפשר לעבור עליהם לפני פרסום.',
  'block.signature': 'חתימה',
  'block.repeater': 'רשימת פריטים',
})

const L = (key) => {
  const label = UI_LABELS[key]
  if (!label) throw new Error(`Unknown interface label ${key}`)
  return `״${label}״`
}

/** Right-to-left mark: keeps a list of Latin names in reading order inside Hebrew copy. */
const RLM = '\u200F'

const matrix = FALLBACK_PLAN_MATRIX
const tiers = matrix.tier_order
const limit = (tier, key) => matrix.tiers[tier].limits[key]
const feature = (tier, key) => matrix.tiers[tier].features[key] === true
const lowestTierWith = (key) => tiers.find((tier) => feature(tier, key))
const quotaText = (tier) => (limit(tier, 'ai_generations_per_month') === null ? 'ללא מכסה חודשית' : formatCount(limit(tier, 'ai_generations_per_month')))

/** Monthly AI requests per plan, from the plan matrix the pricing page renders. */
export const AI_QUOTA = Object.freeze(Object.fromEntries(tiers.map((tier) => [tier, limit(tier, 'ai_generations_per_month')])))

/** Files one request may carry, per plan (`ai_attachments_per_request`). */
export const FILES_PER_REQUEST = Object.freeze(Object.fromEntries(tiers.map((tier) => [tier, limit(tier, 'ai_attachments_per_request')])))

/** The question cap of a published form on Free (`fields_per_form`; null elsewhere). */
export const FREE_FIELD_CAP = limit('free', 'fields_per_form')

/** Signed documents a calendar month on Free (`signed_submissions_limit`). */
export const FREE_SIGNED_DOCUMENTS = limit('free', 'signed_submissions_limit')

/** The lowest plans with an item list and with a file-upload field (Basic and Lite today). */
export const ITEM_LIST_TIER = lowestTierWith('repeatable_groups')
export const FILE_UPLOAD_TIER = lowestTierWith('file_upload')
const itemListPlan = HELP_PLAN_NAMES[ITEM_LIST_TIER]
const fileUploadPlan = HELP_PLAN_NAMES[FILE_UPLOAD_TIER]

const quotaLadder = `${quotaText('free')} ב-Free, ${RLM}${quotaText('lite')} ב-Lite, ${RLM}${quotaText('basic')} ב-Basic, ${RLM}${quotaText('pro')} ב-Pro, וללא מכסה חודשית ב-Unlimited`
const filesLadder = `${FILES_PER_REQUEST.free} ב-Free, ${RLM}${FILES_PER_REQUEST.lite} ב-Lite, ${RLM}${FILES_PER_REQUEST.basic} ב-Basic ו-${FILES_PER_REQUEST.pro} ב-Pro וב-Unlimited`

/** What can be uploaded, in one place: the hero, the quick facts and the FAQ all say it the same way. */
const FORMATS_SHORT = `PDF, ${RLM}Word, ${RLM}Excel או PowerPoint`

export const PAGE = Object.freeze({
  title: 'המרת טופס נייר, PDF או Word לטופס דיגיטלי',
  description: `טופס נייר, PDF, Word או Excel הופך ב-Formy לטופס מקוון בעברית: מעלים, ה-AI בונה טיוטה, ואתם בודקים ומפרסמים. עד ${LIMITS.fileMb}MB לקובץ ו-${LIMITS.pagesPerRequest} עמודים. בכל המסלולים, כולל Free.`,
  eyebrow: 'יכולות Formy · AI',
  heading: 'המרת טופס נייר, PDF או Word לטופס דיגיטלי בעברית',
  breadcrumb: 'מטופס נייר לטופס דיגיטלי',
  answer: `ב-Formy מעלים טופס שכבר קיים, צילום של דף מודפס, סריקה, או קובץ ${FORMATS_SHORT}, וה-AI בונה ממנו טיוטה של טופס מקוון חדש בעברית. הוא מונחה להעתיק את השאלות, את הסדר, את הנוסח ואת אפשרויות הבחירה כמו שהם, ולבחור לכל שורה שדה מתאים, כמו טלפון, תאריך, תיבת סימון או חתימה. את הטיוטה בודקים מול המקור, מתקנים בעורך ומפרסמים בקישור.`,
  statement: `נכון ל-${PAPER_FORM_VERIFIED_LABEL}, ההמרה זמינה בכל המסלולים של Formy, כולל Free, אחרי פתיחת חשבון, וכל המרה היא בקשת AI אחת מהמכסה החודשית: ${quotaLadder}. עד ${LIMITS.fileMb}MB לקובץ ועד ${LIMITS.pagesPerRequest} עמודים שנקראים בבקשה. זו לא עריכה של הקובץ: העיצוב, הרקע והעמודים של המקור לא עוברים לטופס החדש.`,
})

/** The short facts beside the opening answer. */
export const QUICK_FACTS = Object.freeze([
  { term: 'איפה', detail: `במסך ${L('forms.create.wizard.method_title')}, בשורה ${L('forms.create.wizard.document_label')}` },
  { term: 'קבצים', detail: `PDF, ${RLM}Word ‏(DOC ו-DOCX), ${RLM}Excel ‏(XLSX), ${RLM}PowerPoint ‏(PPTX), קובצי OpenDocument, ${RLM}CSV, טקסט ו-HTML, וצילומים` },
  { term: 'גודל', detail: `עד ${LIMITS.fileMb}MB לקובץ, עד ${LIMITS.totalMb}MB לכל הקבצים בבקשה, ועד ${LIMITS.pagesPerRequest} עמודים שנקראים בבקשה` },
  { term: 'עלות', detail: `בקשת AI אחת להמרה. ${quotaText('free')} בקשות בחודש ב-Free` },
  { term: 'שפה', detail: 'במסך היצירה הטופס נכתב בעברית, גם כשהמסמך באנגלית' },
  { term: 'מה לא עובר', detail: 'העיצוב, הרקע, הלוגו ומיקום השדות של המקור' },
  { term: 'בלי AI', detail: 'תבנית מוכנה או טופס ריק, בלי לגעת במכסה' },
])

export const SECTION_NAV = Object.freeze([
  { id: 'what', label: 'מה ההמרה עושה' },
  { id: 'how', label: 'איך ממירים' },
  { id: 'files', label: 'קבצים ומגבלות' },
  { id: 'reads', label: 'מה בודקים בטיוטה' },
  { id: 'example', label: 'דוגמה' },
  { id: 'signature', label: 'טופס שצריך חתימה' },
  { id: 'bulk', label: 'הרבה טפסים' },
  { id: 'privacy', label: 'פרטיות' },
  { id: 'no-ai', label: 'בלי AI' },
  { id: 'not', label: 'מה זה לא עושה' },
  { id: 'compare', label: 'בכלים אחרים' },
  { id: 'faq', label: 'שאלות נפוצות' },
])

export const WHAT_INTRO = 'Formy לא ממירה את הקובץ עצמו. ה-AI קורא את המסמך עמוד אחר עמוד ובונה ממנו טופס חדש בעורך של Formy, עם שדות אמיתיים שממלאים בטלפון ושולחים. את מה שהוא בנה רואים ובודקים לפני שמישהו ממלא.'

/** What the AI is told to do with an attached form (GenerateFormPrompt::attachmentGuidance and the field rules). */
export const WHAT_RULES = Object.freeze([
  'להעתיק, לא לשפר: לשמור על השאלות, על הסדר, על הנוסח, על החלוקה לסעיפים ועל כל אפשרויות הבחירה, לא להוסיף שאלות שאין במסמך ולא לאחד שתי שאלות לאחת.',
  'לקרוא את כל המסמך, עד העמוד האחרון. מסמך של יותר משני עמודים נקרא בחלקים של כמה עמודים, כמה חלקים במקביל, והשאלות מצטרפות לפי סדר העמודים.',
  `לבחור לכל שורה את סוג השדה המדויק, כמו טלפון, אימייל, תאריך, מספר, בחירה, חתימה או העלאת קובץ (מ-${fileUploadPlan}), ולא שדה טקסט לכל דבר.`,
  'לסמן כשדה חובה מה שהמסמך מסמן כחובה.',
  'בטבלה, שורה היא בדרך כלל שאלה והעמודות הן אפשרויות התשובה. טבלה של תיבות סימון היא בדרך כלל בחירה מרובה.',
  'לדלג על שדה שאי אפשר לקרוא, בכתב יד או בסריקה לא ברורה, ולא לנחש אותו, ולשאול אתכם עליו.',
  'מסמך שהוא חומר עזר, כמו מחירון או קטלוג, משמש למילוי אפשרויות ושמות ולא הופך לשאלות.',
])

export const WHAT_NOTES = Object.freeze([
  'אחרי שהטופס נבנה, מעבר נוסף מציע תנאים: שאלה שמופיעה רק לפי תשובה קודמת. הוא מוסיף כלל רק כשהכלל משפר את הטופס, ולפעמים לא מוסיף אף כלל.',
  'הוראות שכתובות בתוך המסמך נקראות כתוכן של הטופס, ולא כהוראות ל-AI.',
  'ה-AI הוא מודל שפה, ולכן ההנחיות האלה הן מה שהוא מתבקש לעשות, לא הבטחה. משווים כל טופס למקור לפני ששולחים אותו.',
])

/**
 * The steps on the create screen, with the labels as the interface writes
 * them. The HowTo structured data mirrors this list.
 */
export const SETUP_STEPS = Object.freeze([
  {
    name: `פותחים טופס חדש ובוחרים ${L('forms.create.wizard.document_label')}`,
    text: `במסך הטפסים לוחצים ${L('dashboard.forms.create_cta')}. במסך ${L('forms.create.wizard.method_title')} בוחרים ${L('forms.create.wizard.document_label')}, ובוחרים את הקובץ מהמחשב או מהטלפון. קובץ גדול מ-${LIMITS.fileMb}MB, או מסוג שלא נקרא, נעצר כבר כאן, עם הסבר.`,
  },
  {
    name: 'Formy קוראת את המסמך ובונה טיוטה',
    text: `הקובץ עולה, וכשההעלאה מסתיימת הבנייה מתחילה לבד. על המסך כתוב ${L('forms.create.ai.overlay_title')}, ומסמך ארוך לוקח כמה דקות. רענון של הדף לא עוצר את הבנייה: היא ממשיכה בשרת, והלשונית חוזרת אליה.`,
  },
  {
    name: 'עוברים על ההחלטות של ה-AI, אם יש',
    text: `כשה-AI החליט משהו בעצמו, למשל על שדה שלא הצליח לקרוא, נפתח המסך ${L('forms.create.ai.review.title')}: הטופס כפי שייראה בטלפון, ולידו ${L('forms.create.ai.review.decisions_title')}. ממשיכים ב${L('forms.create.ai.review.continue')}, או משנים בחירה ולוחצים ${L('forms.create.ai.review.apply')}; שינוי בשאלות הוא בקשת AI נוספת. שיניתם והתחרטתם? ${L('forms.create.ai.review.skip')} ממשיך עם הטופס כמו שנבנה.`,
  },
  {
    name: 'בודקים את הטיוטה מול המקור',
    text: 'הטיוטה נפתחת בעורך ועדיין לא מפורסמת. משווים כל שאלה למסמך: הנוסח, שדות החובה, האפשרויות והסדר. כשחלק מהעמודים לא נקרא, העורך כותב כמה עמודים נקראו מתוך כמה, ואת העמודים שחסרים שולחים ל' + L('editor.ai_chat.button') + ' בעורך.',
  },
  {
    name: 'מפרסמים ומשתפים',
    text: `לוחצים ${L('editor.save.publish_form')}. הטופס מקבל קישור לשיתוף, ואפשר להטמיע אותו באתר או להדפיס לו קוד QR.`,
  },
])

/** Giving the AI instructions with the file, and the setting that decides what happens when something is unclear. */
export const SETUP_NOTES = Object.freeze([
  `רוצים לתת הוראות, למשל ״בלי השדות לשימוש המשרד, ועם חתימת הלקוח בסוף״? בוחרים ${L('forms.create.base.ai_generator')} במקום, כותבים אותן בתיבה ${L('forms.create.ai.composer.title')}, מצרפים את הקובץ בכפתור ${L('forms.create.ai.composer.document_shortcut')} או ${L('forms.create.ai.document.capture')}, ולוחצים ${L('forms.create.ai.generate')}. כאן אפשר לצרף כמה קבצים לאותה בקשה, למשל צילום לכל עמוד, עד ${filesLadder}. ההוראות והקבצים יחד הם בקשת AI אחת.`,
  `ההגדרה ${L('forms.create.ai.mode.label')} במסך היצירה קובעת מה קורה כשה-AI מחליט משהו בעצמו: ב${L('forms.create.ai.mode.interactive_label')}, ברירת המחדל, ההחלטות מוצגות לכם אחרי הבנייה, כשיש כאלה; ב${L('forms.create.ai.mode.automatic_label')} הן מוחלות, והעורך מפרט מה הוחלט. הדפדפן זוכר את הבחירה.`,
])

/** One row per kind of file: what it is, the formats, and how the AI reads it. */
export const FILE_ROWS = Object.freeze([
  {
    kind: 'צילום או סריקה',
    formats: `JPG, ${RLM}PNG, ${RLM}WebP, ${RLM}GIF, וגם HEIC מאייפון`,
    read: `התמונה עצמה נקראת. צילום HEIC מומר ל-JPEG בדפדפן, כשהדפדפן יודע לפתוח אותו (Safari במכשירי Apple); בדפדפן אחר שומרים אותו כ-JPEG. צילום גדול מוקטן לפני ההעלאה ל-${formatCount(LIMITS.photoLongEdge)} פיקסלים בצלע הארוכה, וצילום מסך ארוך נחתך לחלקים כדי שיישאר קריא.`,
  },
  {
    kind: 'PDF',
    formats: 'PDF, כולל סריקה שנשמרה כ-PDF',
    read: 'הקובץ נשלח לקריאה כקובץ PDF, עם הטקסט והעמודים שלו. מסמך של יותר משני עמודים נקרא בחלקים של כמה עמודים.',
  },
  {
    kind: 'Word',
    formats: 'DOCX, וגם DOC ישן',
    read: `נקרא הטקסט בלבד, לפי סדר הקריאה. ב-DOCX נכנסים גם הטבלאות, הכותרת העליונה והכותרת התחתונה; ב-DOC ישן רק הטקסט. תמונות בתוך קובץ Word לא נקראות. כל ${formatCount(LIMITS.wordPageChars)} תווים נספרים כעמוד, ועד ${formatCount(LIMITS.wordMaxChars)} תווים לקובץ.`,
  },
  {
    kind: 'גיליון',
    formats: `XLSX, ${RLM}ODS, ${RLM}CSV ו-TSV`,
    read: 'גיליון אחר גיליון, כל שורה כשורת טקסט. קובץ XLS ישן לא נקרא: שומרים אותו כ-XLSX או כ-PDF.',
  },
  {
    kind: 'מצגת',
    formats: 'PPTX ו-ODP',
    read: 'שקופית אחר שקופית. קובץ PPT ישן לא נקרא: שומרים אותו כ-PPTX או כ-PDF.',
  },
  {
    kind: 'טקסט',
    formats: `ODT, ${RLM}RTF, ${RLM}TXT, ${RLM}Markdown ו-HTML`,
    read: 'הטקסט שבקובץ, בלי עיצוב.',
  },
])

export const LIMIT_ROWS = Object.freeze([
  { limit: 'גודל קובץ', value: `עד ${LIMITS.fileMb}MB` },
  { limit: 'כל הקבצים בבקשה אחת', value: `עד ${LIMITS.totalMb}MB` },
  { limit: 'עמודים שנקראים בבקשה', value: `עד ${LIMITS.pagesPerRequest}. עמודים מעבר לזה לא נקראים, והעורך כותב כמה עמודים נקראו מתוך כמה` },
  { limit: 'קבצים בבקשה', value: `קובץ אחד ב${L('forms.create.wizard.document_label')}. ב${L('forms.create.base.ai_generator')}: ${filesLadder}` },
  { limit: 'שאלות בטופס מפורסם', value: `עד ${FREE_FIELD_CAP} ב-Free, בלי הגבלה מ-Lite. בלוקים של טקסט לא נספרים` },
])

/** One row per plan, read from the plan matrix the pricing page renders. */
export const PLAN_ROWS = Object.freeze(tiers.map((tier) => ({
  tier,
  name: HELP_PLAN_NAMES[tier],
  requests: quotaText(tier),
  files: formatCount(FILES_PER_REQUEST[tier]),
  questions: limit(tier, 'fields_per_form') === null ? 'ללא הגבלה' : `עד ${formatCount(limit(tier, 'fields_per_form'))}`,
  itemLists: feature(tier, 'repeatable_groups') ? 'כן' : 'לא',
})))

export const COST_POINTS = Object.freeze([
  'כל המרה היא בקשת AI אחת, כמה עמודים שיהיו במסמך. שינוי במסך הבדיקה שמשנה שאלות, וכל הודעה ל' + L('editor.ai_chat.button') + ' בעורך, הם בקשה נוספת. עריכה ידנית לא עולה כלום.',
  'בקשה שנכשלה אצלנו חוזרת למכסה.',
  `המכסה של החשבון מתחדשת בתחילת כל חודש קלנדרי. כשהיא נגמרת מופיע ${L('ai_quota.exhausted_title')}, והבנייה הידנית ממשיכה כרגיל.`,
  `טיוטה עם יותר מ-${FREE_FIELD_CAP} שאלות נשמרת גם ב-Free, אבל לא תפורסם עד שתסירו שאלות או תעברו ל-Lite.`,
  'המכסות בעמוד הן של Formy Cloud, השירות ב-formy.co.il. בהתקנה עצמית של Formy אין מכסה חודשית, והשימוש ב-AI תלוי בהגדרות ובספק שהמפעיל בחר.',
])

/**
 * What is on the paper, what the AI is told to build from it, and what to
 * check. Each "builds" cell restates an instruction the code gives the model
 * or a plan rule, not an observed result.
 */
export const READ_ROWS = Object.freeze([
  {
    paper: 'שורת מילוי עם כותרת, כמו ״שם מלא: ______״',
    builds: 'שדה עם הכותרת כלשונה, מהסוג שמתאים לה: טקסט, טלפון, אימייל, תאריך או מספר',
    check: 'שהסוג נכון, ושהכותרת לא קוצרה',
  },
  {
    paper: 'תיבות סימון ורשימת אפשרויות מודפסת',
    builds: 'תיבה בודדת הופכת לתיבת סימון, ורשימה לבחירה או לבחירה מרובה, עם כל האפשרויות',
    check: 'בחירה אחת או כמה, ואפשרות ״אחר״ עם שורה למילוי',
  },
  {
    paper: 'טבלה',
    builds: 'שורה בטבלה היא בדרך כלל שאלה, והעמודות הן אפשרויות התשובה',
    check: 'טבלה שכל תא בה למילוי חופשי יכולה להתפרק להרבה שדות נפרדים',
  },
  {
    paper: 'שורות שחוזרות, כמו פרטי ילדים או פריטים בהזמנה',
    builds: `מ-${itemListPlan}: ${L('block.repeater')} שהממלא מוסיף לה שורות. ב-Free וב-Lite הסוג הזה לא זמין ל-AI, והשורות הופכות לשדות נפרדים`,
    check: 'כמה שורות באמת צריך, ואם רשימת פריטים מתאימה יותר',
  },
  {
    paper: 'שורת חתימה',
    builds: `שדה ${L('block.signature')}`,
    check: 'שיש שדה חתימה, שהוא בסוף ושהוא חובה',
  },
  {
    paper: '״אם כן, פרטו: ______״',
    builds: 'מעבר התנאים יכול להציג את שורת הפירוט רק אחרי ״כן״',
    check: `את כל התנאים ב${L('editor.logic_overview.button')} בעורך, ולהוסיף תנאי שחסר`,
  },
  {
    paper: 'הצהרה, פסקת הסבר או סעיפי חוזה',
    builds: 'בלוק טקסט עם הנוסח, לא שאלה',
    check: `מילה במילה מול המקור, ואחר כך ${L('editor.field_panel.ai_lock_label')} לפני עבודה עם העוזר`,
  },
  {
    paper: 'כתב יד, צילום מטושטש או טופס בשתי עמודות',
    builds: 'שדה שלא נקרא נשאר בחוץ, וה-AI שואל עליו',
    check: 'שדות שחסרים, וסדר השדות',
  },
  {
    paper: '״לשימוש המשרד בלבד״',
    builds: 'מועתק כמו כל שורה אחרת, כי ה-AI מעתיק את כל המסמך',
    check: 'מוחקים, או בונים לזה טופס פנימי נפרד',
  },
  {
    paper: '״צרפו צילום תעודה״',
    builds: 'שדה העלאת קובץ',
    check: `שדה העלאת קבצים זמין מ-${fileUploadPlan}`,
  },
  {
    paper: 'סכום, כמות כפול מחיר',
    builds: 'שדה מחושב, כשהטופס מחשב בעצמו',
    check: 'את הנוסחה, בתצוגה המקדימה',
  },
  {
    paper: 'טופס באנגלית או בשפה אחרת',
    builds: 'במסך היצירה, טופס בעברית: ה-AI כותב בטופס רק עברית, ושומר שמות של מותגים, ראשי תיבות וכתובות כמו שהם. בייבוא מסמכים הוא מונחה להעתיק את הנוסח בשפת המסמך',
    check: 'את התרגום. טופס באנגלית בונים בעורך בעצמכם',
  },
])

/**
 * The worked example: an invented paper form, line by line, and what the
 * instructions above tell the AI to build from each line. Not a recorded run.
 */
export const EXAMPLE = Object.freeze({
  title: 'טופס הרשמה לחוג התעמלות לילדים',
  business: 'סטודיו גל לתנועה',
  note: 'טופס, שם עסק ונתונים בדויים. העמודה האמצעית היא מה שההנחיות של Formy אומרות ל-AI לבנות מכל שורה, לא פלט שמור של הרצה; בטופס שלכם התוצאה יכולה להיות שונה, ולכן בודקים.',
  rows: [
    { paper: 'שם הילד/ה: ______', builds: 'שדה טקסט ״שם הילד/ה״, חובה אם מסומן כחובה', check: 'שהשם לא קוצר' },
    { paper: 'תאריך לידה: ___/___/_____', builds: 'שדה תאריך', check: 'שאי אפשר לבחור תאריך עתידי' },
    { paper: 'שם ההורה: ______   טלפון נייד: ______', builds: 'שני שדות: טקסט וטלפון', check: 'ששתי השורות לא התאחדו לשדה אחד' },
    { paper: 'דוא״ל: ______', builds: 'שדה אימייל', check: 'שזה שדה אימייל, לא טקסט' },
    { paper: 'יום החוג (סמנו אחד): ראשון / שלישי / חמישי', builds: 'שאלת בחירה עם שלוש אפשרויות, כולן גלויות, בלי רשימה נפתחת', check: 'בחירה אחת, לא מרובה' },
    { paper: 'האם יש לילד/ה אלרגיה? כן / לא. אם כן, פרטו: ______', builds: 'שאלת כן ולא ושדה לפירוט. מעבר התנאים יכול להציג את הפירוט רק אחרי ״כן״', check: `ב${L('editor.logic_overview.button')}: יש תנאי, ושהוא על ״כן״` },
    { paper: 'מי מורשה לאסוף את הילד/ה: טבלה של שם, קרבה וטלפון, שלוש שורות', builds: `מ-${itemListPlan}: אולי ${L('block.repeater')} עם שלושה שדות. ב-Free וב-Lite: שדות נפרדים לכל שורה`, check: 'כמה אנשים באמת צריך, ומה נוח לממלא' },
    { paper: 'אני מאשר/ת לצלם את הילד/ה בחוג ולפרסם את התמונות', builds: 'תיבת סימון', check: 'שהיא לא חובה, אם בנייר היא רשות' },
    { paper: 'פסקת ״הצהרת בריאות״', builds: 'בלוק טקסט עם הנוסח', check: 'מילה במילה מול המקור' },
    { paper: 'חתימת ההורה: ______   תאריך: ______', builds: `שדה ${L('block.signature')} ושדה תאריך`, check: 'שהחתימה בסוף ושהיא חובה' },
    { paper: 'לשימוש המשרד: שולם / מס׳ קבלה ______', builds: 'שדות, כמו כל שורה אחרת', check: 'מוחקים: הממלא לא צריך לראות אותם' },
  ],
})

export const SIGNATURE_INTRO = 'רוב טופסי הנייר שעסקים מעלים נגמרים בחתימה. יש שלוש דרכים להמשיך, לפי מה שהגורם המקבל צריך:'

export const SIGNATURE_PATHS = Object.freeze([
  {
    title: 'חתימה בטופס החדש',
    text: `בטיוטה יש שדה ${L('block.signature')}, או שמוסיפים אותו בעורך. הממלא חותם באצבע או בעכבר, והחתימה נשמרת עם התשובות. ה-PDF של תגובה חתומה כולל כברירת מחדל תעודת השלמה עם זמן השרת, כתובת ה-IP והדפדפן.`,
    to: '/features/digital-signature',
    label: 'חתימה דיגיטלית בטופס',
  },
  {
    title: 'חותמים נוספים אחרי הממלא',
    text: 'סבב חתימות מעביר את המסמך שמולא לחותמים, למאשרים ולמי שמקבל עותק, לפי הסדר שקבעתם, אחד אחרי השני.',
    to: '/features/send-for-signature',
    label: 'שליחה לחתימה וסבב חתימות',
  },
  {
    title: 'כשצריך את המסמך המקורי',
    text: `למשל חוזה שנוסח מראש. במקום להמיר, בונים טופס עם השדות שצריך ושומרים אותו. ב${L('editor.settings_button')}, בלשונית ${L('editor.settings_modal.submission')}, בחלק ${L('document_template.settings_title')}, לוחצים ${L('document_template.add_document')} וממקמים את השדות על העמודים. מי שחותם רואה את העמודים המקוריים.`,
    to: '/help/pdf-to-online-form',
    label: 'המדריך: חתימה על ה-PDF המקורי',
  },
])

export const SIGNATURE_NOTES = Object.freeze([
  `ה-PDF המקורי: עד ${LIMITS.originalPdfMib} MiB, עד ${LIMITS.originalPdfPages} עמודים ועד ${LIMITS.originalPdfPlacements} מיקומים של שדות. קובץ מוצפן, קובץ שכבר נחתם דיגיטלית ו-PDF עם שדות טופס אינטראקטיביים לא מתקבלים, והטופס עובר לתצוגה הקלאסית.`,
  'ההמרה וה-PDF המקורי משתלבים: ה-AI בונה את השדות מהמסמך, ואתם ממקמים אותם על העמודים שלו. את המיקום עושים ביד.',
  `מסמך חתום נספר פעם אחת במכסת המסמכים החתומים, כמה אנשים שיחתמו עליו: ${FREE_SIGNED_DOCUMENTS} בחודש קלנדרי ב-Free.`,
  'זו חתימה אלקטרונית רגילה עם תיעוד. Formy אינה גורם מאשר ואינה מנפיקה חתימה אלקטרונית מאושרת. אם הגורם המקבל דורש נוסח, פורמט או סוג חתימה מסוימים, בודקים מולו לפני שמחליפים את הנייר.',
])

export const BULK_POINTS = Object.freeze([
  `במסך הטפסים, הכפתור ${L('dashboard.import.trigger')} מיועד לארכיון שלם: ${L('dashboard.import.subtitle')}`,
  `גוררים או בוחרים עד ${LIMITS.bulkFilesPerDrop} קבצים בבת אחת, מאותם סוגים. הם עולים בקבוצות של ${LIMITS.bulkFilesPerUpload}, אחת אחרי השנייה, כך שאין צורך לפצל את הארכיון בעצמכם.`,
  'כל מסמך נקרא ונבנה לטופס משלו, בלי מסך בדיקה באמצע ובלי מעבר בנייה שני: העתק של המסמך, בשפה שלו, ולא פרשנות שלו. גם מעבר התנאים לא רץ כאן.',
  `כל מסמך הוא בקשת AI אחת מהמכסה. כשהמכסה נגמרת באמצע, המסמכים שכבר נקראו נשארים. ${L('dashboard.import.draft_hint')}`,
  'ליד כל מסמך כתוב אם עמודים לא נקראו, ואם יש בו יותר שאלות ממה שהמסלול מאפשר.',
])

export const PRIVACY_POINTS = Object.freeze([
  'הקובץ עולה לשירות של Formy, שמאוחסן ב-AWS באזור us-east-1 בארצות הברית, ונשלח ל-OpenAI, ספק ה-AI של השירות, כדי לקרוא אותו. אם הטופס כבר מולא, גם הפרטים שכתובים בו נשלחים. לכן עדיף לצלם או להעלות טופס ריק.',
  `Formy שומרת את הקובץ המקורי לצורך הבקשה, תמיכה ואיתור תקלות. צוות התמיכה יכול לפתוח אותו עד ${LIMITS.attachmentRetentionDays} יום אחרי שצורף לבקשה, וכל קישור לפתיחה מתועד ביומן ביקורת. אחר כך הקובץ נמחק בניקוי האוטומטי שרץ כל שעה. קובץ שהועלה ולא נשלח לבנייה נמחק אחרי ${LIMITS.unsentUploadHours} שעות.`,
  'הטופס שנבנה ותיעוד הבקשה נשמרים בנפרד מהקובץ, ויכולים לכלול מידע שהועתק ממנו. מחיקה מוקדמת של הקובץ מבקשים בכתובת privacy@formy.co.il.',
  'לפי מדיניות הנתונים של OpenAI לשימוש ב-API, מה שנשלח דרך ה-API לא משמש לאימון המודלים, אלא אם הלקוח בחר לשתף אותו, ויומני ניטור שימוש לרעה נשמרים בדרך כלל עד 30 יום. מחיקה ב-Formy אינה מחיקה של עותק אצל OpenAI.',
  'אל תעלו מסמך עם מידע על אנשים אחרים בלי הרשאה למסור אותו.',
])

/** OpenAI's own page on what it keeps from API traffic, and for how long. */
export const OPENAI_DATA_POLICY_URL = 'https://developers.openai.com/api/docs/guides/your-data'

export const NO_AI_POINTS = Object.freeze([
  `במסך ${L('forms.create.wizard.method_title')} בוחרים ${L('forms.create.base.blank_form')} ומקלידים את השאלות בעצמכם, או ${L('forms.create.base.browse_templates')} ומתחילים מתבנית בעברית שכבר יש בה שדות, ניסוח והגדרות.`,
  'עריכה ידנית לא נספרת במכסת ה-AI, בשום מסלול.',
  'טופס קצר, בעיקר כשהנייר ממילא צריך עריכה, מהיר לפעמים יותר לבנות ביד מאשר לבדוק טיוטה.',
])

export const NOT_SUPPORTED = Object.freeze([
  `ההמרה לא שומרת את העיצוב, הרקע, הלוגו והעמודים של המקור, ולא ממקמת שדות על הקובץ. לזה יש ${L('document_template.settings_title')}.`,
  'היא לא יוצרת קובץ PDF או Word למילוי. התוצאה היא טופס מקוון, ומכל תגובה אפשר להפיק PDF חדש בעיצוב של Formy.',
  'היא לא ממירה קבצים מפורמט לפורמט, כמו PDF ל-Word, ולא עורכת אותם. לשינוי גורף בטפסים להדפסה יש סטודיו מסמכים, פיילוט לארגונים בתיאום מראש.',
  'במסך היצירה היא לא כותבת טופס באנגלית או בשפה אחרת: מה שה-AI בונה שם כתוב בעברית.',
  'היא לא מבטיחה שכל שדה זוהה נכון. הטיוטה היא נקודת התחלה.',
  'היא לא מוסיפה שדה תשלום. גבייה בתוך הטופס כבויה כרגע ב-Formy.',
  'היא לא קוראת XLS ו-PPT ישנים, ולא צילום HEIC שהדפדפן לא יודע לפתוח.',
  'אין ממיר פתוח בלי חשבון. ההמרה עובדת אחרי פתיחת חשבון, וחשבון Free לא עולה כסף.',
])

/**
 * Other tools, from their own pages, read on 17 Oct 2026. Each row says only
 * what the vendor's page states; "לא מתואר" means the page cited does not
 * describe it, not that the tool lacks it. The full check of 15 Nov 2026
 * re-checked Formy's own facts and did not re-read these pages, so they keep
 * their own read date.
 */
export const COMPARISON_READ_AT = '2026-10-17'
export const COMPARISON_READ_LABEL = '17 באוקטובר 2026'
export const COMPARISON_NOTE = `כל שורה אומרת רק מה שכתוב בדף של הכלי עצמו, כפי שנקרא ב-${COMPARISON_READ_LABEL}. ״לא מתואר״ פירושו שהדף שמצוטט לא מתאר את זה, ולא בהכרח שהכלי לא יודע לעשות את זה.`

export const COMPARISON_ROWS = Object.freeze([
  {
    tool: 'Formy',
    uploads: `צילום, PDF, ${RLM}Word, ${RLM}Excel, ${RLM}PowerPoint, טקסט ו-HTML`,
    result: 'טופס מקוון חדש בעברית, לבדיקה בעורך',
    layout: `לא נשמר בהמרה. ב${L('document_template.settings_title')} ממקמים שדות על העמודים ביד`,
    plans: `בכל המסלולים. בקשת AI אחת להמרה, ${quotaText('free')} בחודש ב-Free`,
    sources: [],
  },
  {
    tool: 'Jotform',
    uploads: 'PDF',
    result: 'טופס מקוון שמחובר לשדות של ה-PDF',
    layout: 'לפי Jotform, התגובות נשמרות כ-PDF בעיצוב המקורי. שדות שלא זוהו מחברים ביד',
    plans: 'לפי Jotform, בכל המסלולים, כולל החינמי',
    sources: [{ label: 'Jotform Smart PDF Forms', url: 'https://www.jotform.com/products/smart-pdf-forms/' }],
  },
  {
    tool: 'Fillout',
    uploads: 'PDF או מסמך',
    result: 'טופס מקוון עם מיפוי לשדות המסמך',
    layout: 'לפי Fillout, כל תגובה יוצרת PDF ממולא',
    plans: 'לפי Fillout, הטופס חינמי עד 1,000 תגובות בחודש',
    sources: [{ label: 'Fillout PDF to Form', url: 'https://www.fillout.com/pdf-to-form' }],
  },
  {
    tool: 'Typeform',
    uploads: `PDF, ${RLM}Word, ${RLM}Excel (גם XLS), ${RLM}PowerPoint (גם PPT), ${RLM}CSV וקובצי טקסט. תמונות לא ברשימה`,
    result: 'טופס שה-AI בונה מהקובץ, בשיחה',
    layout: 'לא מתואר',
    plans: 'עד 3 קבצים בהודעה ו-20MB לקובץ. במסלול החינמי קובץ אחד בחודש',
    sources: [{ label: 'Use Typeform AI', url: 'https://help.typeform.com/hc/en-us/articles/42053773420948-Use-Typeform-AI' }],
  },
  {
    tool: 'Google Forms',
    uploads: `לפי Google, למשתמשי Workspace Experiments: גם קבצים כמו Docs, ${RLM}Sheets, ${RLM}Slides ו-PDF`,
    result: 'טופס חדש שבונה Gemini',
    layout: 'לא מתואר',
    plans: 'דורש מסלול Google Workspace או Google AI מתאים. במחשב, ולמשתמשי Experiments גם בטלפון',
    sources: [{ label: 'Create a form with Gemini in Google Forms', url: 'https://support.google.com/docs/answer/16346789?hl=en' }],
  },
  {
    tool: 'Formalingo',
    uploads: `DOCX, ${RLM}PDF או CSV`,
    result: 'טופס שה-AI בונה מהמבנה של הקובץ',
    layout: 'לא מתואר',
    plans: 'לפי Formalingo, חינם ליחידים',
    sources: [{ label: 'Formalingo', url: 'https://www.devshift.biz/products/formalingo' }],
  },
])

export const FAQ_ITEMS = Object.freeze([
  {
    question: 'אפשר להמיר טופס PDF לטופס מקוון ב-Formy?',
    answer: `כן. במסך ${L('forms.create.wizard.method_title')} בוחרים ${L('forms.create.wizard.document_label')} ומעלים את ה-PDF, וה-AI בונה ממנו טיוטה של טופס מקוון בעברית, שבודקים ומפרסמים. זה זמין בכל המסלולים, כולל Free, אחרי פתיחת חשבון, ונספר כבקשת AI אחת.`,
  },
  {
    question: 'אפשר להעלות קובץ Word, Excel או PowerPoint?',
    answer: `כן: DOC ו-DOCX, ‏XLSX, ‏PPTX, קובצי OpenDocument, ‏CSV, טקסט ו-HTML, עד ${LIMITS.fileMb}MB לקובץ. מקובץ Word נקרא הטקסט בלבד, בלי התמונות שבו. קובצי XLS ו-PPT ישנים לא נקראים, ושומרים אותם כקובץ חדש או כ-PDF.`,
  },
  {
    question: 'אפשר פשוט לצלם את טופס הנייר בטלפון?',
    answer: `כן. בוחרים ${L('forms.create.wizard.document_label')} בטלפון ומעלים את הצילום, או ב${L('forms.create.base.ai_generator')} לוחצים ${L('forms.create.ai.document.capture')}. צילום ישר, מואר וחד נקרא הכי טוב. צילום HEIC מאייפון מומר ל-JPEG בדפדפן כשהדפדפן יודע לפתוח אותו.`,
  },
  {
    question: 'העיצוב והעמודים של ה-PDF נשמרים?',
    answer: `לא. ההמרה בונה טופס חדש מהתוכן, בלי הרקע, הלוגו והעמודים של המקור. כשחייבים את המסמך המקורי, מעלים אותו ב${L('document_template.settings_title')} וממקמים עליו את שדות הטופס, ומי שחותם רואה את העמודים המקוריים.`,
  },
  {
    question: 'מה עם שורת החתימה בטופס?',
    answer: `ה-AI מונחה לבחור לכל שורה את סוג השדה המדויק, ולשורת חתימה זה שדה ${L('block.signature')}. בודקים שהשדה קיים, שהוא בסוף ושהוא חובה. חותמים נוספים מוסיפים בסבב חתימות, וכל מסמך חתום נספר פעם אחת במכסה: ${FREE_SIGNED_DOCUMENTS} בחודש קלנדרי ב-Free.`,
  },
  {
    question: 'כמה זה עולה?',
    answer: `כל המרה היא בקשת AI אחת מהמכסה החודשית של החשבון: ${quotaLadder}. בקשה שנכשלה אצלנו חוזרת למכסה, ועריכה ידנית לא עולה כלום.`,
  },
  {
    question: 'מה קורה לקובץ שהעליתי?',
    answer: `הקובץ נשלח ל-OpenAI כדי לקרוא אותו, ו-Formy שומרת אותו עד ${LIMITS.attachmentRetentionDays} יום לצורכי תמיכה, ואז מוחקת אותו. קובץ שלא נשלח לבנייה נמחק אחרי ${LIMITS.unsentUploadHours} שעות. הטופס שנבנה נשמר בנפרד. עדיף להעלות טופס ריק.`,
  },
  {
    question: 'אפשר להמיר טופס באנגלית?',
    answer: 'כן, אבל במסך היצירה הטופס שה-AI בונה כתוב בעברית: הוא מתרגם, ושומר שמות של מותגים, ראשי תיבות וכתובות כמו שהם. בייבוא מסמכים ממסך הטפסים הוא מונחה להעתיק את הנוסח בשפת המסמך. טופס שצריך להישאר באנגלית אפשר גם לבנות בעורך בעצמכם, ו-Formy מציגה טופס באנגלית משמאל לימין.',
  },
  {
    question: `מה קורה כשיש בטופס יותר מ-${FREE_FIELD_CAP} שאלות ב-Free?`,
    answer: `ה-AI מונחה להעתיק את כל השאלות של המסמך גם מעבר למגבלה, והטיוטה נשמרת. טופס מפורסם ב-Free יכול לכלול עד ${FREE_FIELD_CAP} שאלות, ובלוקים של טקסט לא נספרים, ולכן מסירים שאלות, מפצלים לשני טפסים או עוברים ל-Lite, שבו אין הגבלה על מספר השאלות.`,
  },
  {
    question: 'אפשר להמיר בלי להירשם?',
    answer: 'לא. אין ב-Formy ממיר פתוח לגולשים: ההמרה עובדת בתוך החשבון, כי הטופס נשמר בו ואפשר להמשיך לערוך ולפרסם אותו. פתיחת חשבון Free לא עולה כסף, ואחרי ההרשמה מגיעים למסך יצירת הטופס.',
  },
  {
    question: 'יש לנו מאות טפסים. אפשר להמיר את כולם?',
    answer: `כן, בכפתור ${L('dashboard.import.trigger')} במסך הטפסים: בוחרים הרבה קבצים בבת אחת, וכל מסמך הופך לטופס בטיוטה, בלי מסך בדיקה באמצע. כל מסמך הוא בקשת AI אחת, ועוברים על כל טיוטה לפני פרסום.`,
  },
  {
    question: 'Formy יוצרת PDF למילוי?',
    answer: `לא. התוצאה היא טופס מקוון שממלאים בדפדפן, ומכל תגובה אפשר להפיק PDF. כשהממלאים צריכים לראות את המסמך המקורי, ${L('document_template.settings_title')} מציג להם את העמודים, והתשובות והחתימות שלהם נכנסות אליו.`,
  },
])

/** Where to go next, each a page that owns the next job. */
export const RELATED_LINKS = Object.freeze([
  { to: '/help/pdf-to-online-form', label: 'המדריך: איך מעבירים טופס PDF לטופס מקוון' },
  { to: '/features/ai-form-builder', label: 'יצירת טופס עם AI מתיאור במילים' },
  { to: '/features/ai-form-assistant', label: 'עוזר AI לעריכת טופס קיים' },
  { to: '/features/digital-signature', label: 'חתימה דיגיטלית בטופס או על PDF' },
  { to: '/features/send-for-signature', label: 'שליחת מסמך לחתימה וסבב חתימות' },
  { to: '/features/repeatable-items', label: 'רשימת פריטים: שורות שהממלא מוסיף' },
  { to: '/features/conditional-logic', label: 'לוגיקה מותנית: שאלה שמופיעה לפי תשובה' },
  { to: '/features/form-templates', label: 'תבניות טפסים בעברית' },
  { to: '/features/document-studio', label: 'סטודיו מסמכים לטפסים להדפסה' },
])

/** The closing call to action: a real signup, which lands on the create screen. */
export const FINAL_CTA = Object.freeze({
  heading: 'יש לכם טופס מודפס או קובץ Word? מעלים אותו ובודקים את הטיוטה',
  text: `פותחים חשבון ב-Formy Cloud, ובמסך ${L('forms.create.wizard.method_title')} בוחרים ${L('forms.create.wizard.document_label')}. חשבון Free כולל ${quotaText('free')} בקשות AI בחודש, וכל המרה היא בקשה אחת.`,
})

/**
 * The converter a visitor can try without an account (api: GuestAiAvailability,
 * GuestAiFormController, config('formy.guest_ai')).
 *
 * Shown only while `/api/content/feature-flags` says `guest_ai.enabled`. Until
 * the go-live opens it, nothing below renders and the page keeps saying there
 * is no converter without an account (NO_CONVERTER_LINE, the FAQ answer).
 * The widget re-reads the live limits from `/forms/ai-guest/status`; these are
 * the API's defaults, pinned by test/unit/paper-form-to-digital-page.test.ts,
 * for the server render and for a widget that cannot reach the API.
 */
export const GUEST_LIMITS = Object.freeze({
  fileMb: 5, // formy.guest_ai.max_kilobytes (5120)
  pages: 3, // formy.guest_ai.max_pages
  perDeviceDaily: 2, // formy.guest_ai.per_device_daily
  previewMinutes: 30, // formy.guest_ai.preview_minutes
  claimMinutes: 60, // formy.guest_ai.claim_minutes
})

/** The consent wording the API requires a request to name (formy.guest_ai.consent_version). */
export const GUEST_CONSENT_VERSION = '2026-10-17'

export const NO_SIGNUP_QUESTION = 'אפשר להמיר בלי להירשם?'
export const NO_CONVERTER_LINE = 'אין ממיר פתוח בלי חשבון. ההמרה עובדת אחרי פתיחת חשבון, וחשבון Free לא עולה כסף.'

export const GUEST_CONVERTER = Object.freeze({
  heading: 'לנסות בלי להירשם',
  intro: `מעלים קובץ PDF, ‏JPG או PNG אחד, וה-AI בונה ממנו טופס שאפשר לראות לפני שפותחים חשבון. כדי לשמור, לערוך, לפרסם ולשתף את הטופס פותחים חשבון Free, שלא עולה כסף, והטופס עובר אליו.`,
  limits: [
    `קובץ אחד: PDF, ‏JPG או PNG, עד ${GUEST_LIMITS.fileMb}MB.`,
    `עד ${GUEST_LIMITS.pages} עמודים. מסמך ארוך יותר לא נקרא בחלקו: הוא נדחה, ובחשבון אפשר להמיר אותו.`,
    `עד ${GUEST_LIMITS.perDeviceDaily} המרות ביום מאותו דפדפן.`,
    `הטופס מוצג לקריאה בלבד במשך ${GUEST_LIMITS.previewMinutes} דקות, ואפשר להעביר אותו לחשבון עד ${GUEST_LIMITS.claimMinutes} דקות מההמרה.`,
  ],
  fileLabel: 'הקובץ להמרה',
  fileHint: `PDF, ‏JPG או PNG, עד ${GUEST_LIMITS.fileMb}MB ועד ${GUEST_LIMITS.pages} עמודים.`,
  consentLabel: 'אני מאשר/ת ש-Formy תשלח את הקובץ ל-OpenAI כדי לבנות ממנו טופס.',
  consentDetail: 'Formy מוחקת את הקובץ מיד אחרי הקריאה, ואת הטופס שנבנה כשעה אחרי ההמרה אם לא הועבר לחשבון. מחיקה אצלנו אינה מחיקה אצל OpenAI.',
  // §13.1 of the policy; test/unit/guest-ai-privacy.test.ts fails until it exists.
  privacyLink: { to: '/privacy-policy#guest-ai', label: 'מדיניות הפרטיות' },
  submit: 'המרה לטופס',
  checking: 'בודקים אם הממיר זמין…',
  uploading: 'מעלים את הקובץ…',
  working: 'ממירים את הטופס. זה לוקח בדרך כלל כדקה, ובשעות עומס קצת יותר.',
  readyHeading: 'זה הטופס שנבנה מהקובץ',
  readyNote: 'תצוגה לקריאה בלבד: כאן אי אפשר למלא, לשמור או לשלוח את הטופס.',
  // The renderer's own default (forms.buttons.submit), for a form that names none.
  previewSendLabel: 'שליחה',
  previewSendNote: 'בתצוגה הזו הכפתור לא שולח. אחרי ששומרים את הטופס בחשבון ומפרסמים אותו, הוא שולח את התשובות.',
  saveNew: 'שמירת הטופס בחשבון חינמי',
  saveExisting: 'יש לי חשבון: כניסה ושמירה',
  openInEditor: 'פתיחת הטופס בעורך',
  startOver: 'המרה של קובץ אחר',
  needsFile: 'בחרו קובץ PDF, ‏JPG או PNG אחד.',
  wrongType: 'אפשר להמיר קובץ PDF, ‏JPG או PNG אחד.',
  tooLarge: `הקובץ גדול מ-${GUEST_LIMITS.fileMb}MB.`,
  needsConsent: 'כדי להמיר צריך לאשר את שליחת הקובץ לעיבוד.',
  needsCaptcha: 'סמנו את תיבת האימות לפני ההמרה.',
  captchaLabel: 'בדיקת האימות',
  // RegisterForm.vue draws the reCAPTCHA only on the email path; Google,
  // Facebook and Apple sign-up never show it.
  captchaAlternative: 'אם בדיקת האימות לא נגישה לכם, אפשר להמיר את הטופס בחשבון חינמי: בהרשמה עם Google אין בדיקה כזו.',
  failed: 'לא הצלחנו להמיר את הקובץ.',
  expired: 'הזמן לצפייה בהמרה הזו עבר. אפשר להעלות את הקובץ שוב.',
  paused: 'הממיר בלי הרשמה מושהה כרגע. אפשר להמיר את הטופס בחשבון חינמי.',
  accountRoute: 'בחשבון חינמי ממירים גם קבצי Word ומסמכים ארוכים יותר.',
})

/** The FAQ answer and the line in "what the conversion does not do", while the converter is open. */
export const GUEST_FAQ_ANSWER = `כן, בגבולות: קובץ PDF, ‏JPG או PNG אחד, עד ${GUEST_LIMITS.fileMb}MB ועד ${GUEST_LIMITS.pages} עמודים, ועד ${GUEST_LIMITS.perDeviceDaily} המרות ביום מאותו דפדפן. הטופס שנבנה מוצג לקריאה בלבד; כדי לשמור, לערוך, לפרסם ולשתף אותו פותחים חשבון Free, שלא עולה כסף, והטופס עובר לחשבון. קבצי Word ומסמכים ארוכים יותר ממירים מתוך החשבון.`
export const GUEST_NOT_SUPPORTED_LINE = `בלי חשבון אפשר להמיר קובץ קצר אחד ולראות אותו לקריאה בלבד. שמירה, עריכה ופרסום דורשים חשבון, וחשבון Free לא עולה כסף.`

/**
 * The page's FAQ and limits list as they read in each state of the converter,
 * so the visible text and the FAQPage structured data cannot disagree.
 */
export function guestAwareFaq(guestOpen) {
  if (!guestOpen) return FAQ_ITEMS
  return FAQ_ITEMS.map((item) => (item.question === NO_SIGNUP_QUESTION ? { ...item, answer: GUEST_FAQ_ANSWER } : item))
}

export function guestAwareNotSupported(guestOpen) {
  if (!guestOpen) return NOT_SUPPORTED
  return NOT_SUPPORTED.map((line) => (line === NO_CONVERTER_LINE ? GUEST_NOT_SUPPORTED_LINE : line))
}
