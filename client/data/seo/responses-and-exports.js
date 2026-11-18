/**
 * @fileoverview /features/responses-and-exports: where a form's responses are
 * read, searched, edited and deleted, and how they leave Formy as files
 * ("ניהול תגובות לטופס", "ייצוא תגובות לאקסל", "ייצוא תגובות ל-CSV").
 *
 * Capability manifest ids `responses-view`, `responses-export`, `response-pdf`,
 * `response-summary`, `editable-submissions` and `partial-submissions`
 * (client/data/capability-knowledge/responses.js), plus the /features
 * directory row `update-existing-record`. Everything the page says the product
 * does is read from the code that does it:
 *   - the table, its search, status filter and detail panel: OpenTable.vue,
 *     ViewSubmissionModal.vue and SubmissionExportQuery.php;
 *   - the export dialog, its scopes, formats, columns and row layout:
 *     FormExportModal.vue and lib/forms/submissionExport.js;
 *   - what is inside each file: SubmissionExportWriter.php (BOM, RTL sheet,
 *     numeric cells, cell limits, the id column, the UTC date) and
 *     SubmissionArchiveWriter.php (the two ZIPs and their manifest);
 *   - when a file is prepared in the background, and for how long its links
 *     work: FormExportService.php, ExportFormSubmissionsJob.php and
 *     ExternalSubmissionFileLinkPolicy.php;
 *   - the summary: FormSummaryService.php and FormSummary.vue;
 *   - editing, partial responses and update-instead-of-duplicate:
 *     StoreFormSubmissionJob.php, PublicFormController.php and
 *     FormSubmissionSettings.vue;
 *   - deletion and retention: DeleteFormSubmission.php and
 *     StageFormSubmissionFileDeletions.php;
 *   - the plan gates: api/config/plans.php through the plan matrix.
 *
 * Every number, plan, interface label and source the page states lives in
 * this file, and test/unit/responses-and-exports-page.test.ts pins each one to
 * what makes it true, so the page fails its test before it says something the
 * product stopped doing.
 *
 * Brief and claims ledger: docs/seo/briefs/features/responses-and-exports.md.
 * Author: Tomer Gal (CTO). Approval: approved by Tomer Gal (CTO) — standing
 * approval, 2026-10-16.
 */

import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix.js'

export const RESPONSES_AND_EXPORTS_PATH = '/features/responses-and-exports'

/**
 * The page's capability ids (page provenance), including the ones its claims
 * depend on without being about them: the item list behind per-item rows, the
 * file field behind the files ZIP, the signing records that lock a response,
 * and the connections a downloaded file is the alternative to.
 */
export const RESPONSES_AND_EXPORTS_CAPABILITIES = Object.freeze([
  'responses-view',
  'responses-export',
  'response-pdf',
  'response-summary',
  'editable-submissions',
  'partial-submissions',
  'save-and-continue',
  'update-existing-record',
  'submission-retention',
  'ip-collection',
  'repeatable-group',
  'item-rows',
  'file-upload',
  'signature-field',
  'signing-flow',
  'signing-certificate-and-evidence',
  'email-notifications',
  'google-sheets',
  'webhook',
  'connect-ai-assistants',
  'api-tokens',
  'team-members',
  'form-analytics',
  'unlimited-responses',
  'submission-attribution',
])

/** First published, and the day every fact below was last checked against production. */
export const RESPONSES_AND_EXPORTS_PUBLISHED_AT = '2026-10-17'
export const RESPONSES_AND_EXPORTS_VERIFIED_AT = '2026-10-17'
export const RESPONSES_AND_EXPORTS_VERIFIED_LABEL = '17 באוקטובר 2026'

/** The deployed version the facts were checked against (`version` in /api/content/feature-flags). */
export const VERIFIED_PRODUCTION_VERSION = '22b720cfb'

/** FormExportService::SYNC_EXPORT_THRESHOLD: up to this many matching responses download at once. */
export const SYNC_EXPORT_THRESHOLD = 1000

/** ExportFormSubmissionsJob::TIMEOUT_SECONDS, in minutes. */
export const EXPORT_TIMEOUT_MINUTES = 15

/** SubmissionExportWriter: the Excel limits, which fail the export rather than truncate it. */
export const XLSX_LIMITS = Object.freeze({ cells: 250000, cellCharacters: 32767, textMb: 32 })

/** The worked example under the Excel limit: a sheet of this many columns... */
export const XLSX_EXAMPLE_COLUMNS = 20
/** ...holds this many responses, because the heading row is counted too. */
export const XLSX_EXAMPLE_RESPONSES = XLSX_LIMITS.cells / XLSX_EXAMPLE_COLUMNS - 1

/** The responses table loads this many responses per page (useFormSubmissions, FormSubmissionController). */
export const RESPONSES_PER_PAGE = 100

/** FormSummaryService::MAX_SUBMISSIONS_FOR_SUMMARY and TEXT_LIST_LIMIT. */
export const SUMMARY_MAX_RESPONSES = 10000
export const SUMMARY_TEXT_PAGE = 10

/** FormSummary.vue opens on the last six months. */
export const SUMMARY_DEFAULT_MONTHS = 6

/** ExternalSubmissionFileLinkPolicy: how long a file link in an export works, in hours. */
export const FILE_LINK_HOURS = Object.freeze({ default: 24, options: Object.freeze([24, 72, 168, 336, 720]) })

/** config/formy.php save_for_later.link_ttl_days: a link to continue a saved draft works this many days after the last save. */
export const RESUME_LINK_DAYS = 30

/** What an AI assistant connected over MCP may read per request (data/seo/ai-assistants.js MCP_LIMITS). */
export const MCP_RESPONSES_PER_REQUEST = 50

/** The 14-day Basic trial an account can start once (api/config/formy.php `plan_trial`). */
export const BASIC_TRIAL_DAYS = 14

/**
 * The webhook header that tells a new response from an edited one
 * (WebhookIntegration::eventName).
 */
export const WEBHOOK_EVENTS = Object.freeze({
  header: 'X-Formy-Event',
  created: 'form.submission.created',
  updated: 'form.submission.updated',
})

/**
 * Interface labels the page quotes, keyed by their i18n path in
 * client/i18n/lang/he.json. The page writes them through this map so a label
 * is spelled one way, and the test compares each with he.json.
 */
export const UI_LABELS = Object.freeze({
  'forms.show.nav.submissions': 'תגובות',
  'forms.show.nav.summary': 'סיכום',
  'forms.show.nav.analytics': 'אנליטיקה',
  'forms.show.nav.integrations': 'אינטגרציות',
  'forms.submissions.views.overview': 'סקירה',
  'forms.submissions.views.table': 'טבלת נתונים',
  'forms.submissions.fields.button': 'שדות',
  'forms.submissions.status.all': 'הכול',
  'forms.submissions.status.completed': 'הוגש',
  'forms.submissions.status.partial': 'בתהליך',
  'forms.submissions.columns.created_at': 'תאריך יצירה',
  'forms.submissions.columns.ip_address': 'כתובת IP',
  'forms.submissions.actions.edit': 'עריכה',
  'forms.submissions.actions.delete': 'מחיקה',
  'forms.submissions.actions.verify_signature': 'בדיקת חתימה',
  'forms.submissions.view_title': 'פרטי התגובה',
  'forms.submissions.search_placeholder': 'חיפוש...',
  'forms.submissions.actions.title': 'פעולות',
  'forms.submissions.overview.all_answers': 'לתגובה המלאה',
  'forms.submissions.export_selected': 'ייצוא נבחרות',
  'forms.submissions.delete_confirm': 'למחוק את התגובה הזו? הפעולה אינה הפיכה.',
  'editor.export.button': 'ייצוא',
  'editor.export.title': 'ייצוא תגובות',
  'editor.export.scope': 'תגובות לייצוא',
  'editor.export.scope_all': 'כל התגובות',
  'editor.export.scope_filtered': 'התגובות שתואמות לסינון הנוכחי',
  'editor.export.scope_selected': 'התגובות שנבחרו',
  'editor.export.format': 'סוג הקובץ',
  'editor.export.formats.xlsx': 'גיליון Excel · XLSX',
  'editor.export.formats.csv': 'טבלת CSV',
  'editor.export.formats.json': 'קובץ JSON',
  'editor.export.formats.pdf': 'מסמך PDF',
  'editor.export.formats.pdf_zip': 'מסמכי PDF · קובץ ZIP',
  'editor.export.formats.attachments_zip': 'קבצים שהועלו · קובץ ZIP',
  'editor.export.columns_summary': 'שדות לייצוא',
  'editor.export.columns_all': 'כל שדות התשובה הפעילים',
  'editor.export.columns_visible': 'רק השדות שמוצגים בטבלה',
  'editor.export.columns_custom': 'בחירת שדות',
  'editor.export.created_at': 'תאריך השליחה',
  'editor.export.status': 'סטטוס',
  'editor.export.attribution_field': 'שיוך קמפיין · לבחירה',
  'editor.export.rows_summary': 'מבנה השורות',
  'editor.export.rows_response': 'שורה אחת לכל תגובה',
  'editor.export.action_one': 'ייצוא תגובה אחת',
  'editor.export.close': 'סגירה',
  'editor.export.background_help': 'אפשר לסגור את החלון. ההכנה נמשכת כל עוד נשארים בעמוד הזה; לפתיחה מחדש לוחצים על ייצוא.',
  'editor.export.completed_title': 'הייצוא מוכן',
  'editor.export.download_again': 'הורדת הקובץ שוב',
  'editor.export.failed_xlsx': 'לא הצלחנו ליצור את קובץ ה־Excel. כדאי לבחור פחות תגובות או שדות, או לבחור CSV או JSON לייצוא גדול יותר.',
  'forms.stats.summary.total_submissions': 'סך התגובות',
  'forms.stats.summary.average': 'ממוצע',
  'forms.stats.summary.minimum': 'מינימום',
  'forms.stats.summary.maximum': 'מקסימום',
  'forms.stats.summary.breakdown_label': 'פילוח לפי',
  'forms.stats.summary.average_rating': 'דירוג ממוצע',
  'forms.stats.summary.bar_chart': 'תרשים עמודות',
  'forms.stats.summary.pie_chart': 'תרשים עוגה',
  'forms.stats.summary.status_all': 'הכול',
  'forms.stats.summary.status_completed': 'הושלמו',
  'forms.stats.summary.status_partial': 'חלקיות',
  'forms.stats.summary.view_submission': 'צפייה בתגובה',
  'editor.settings_button': 'הגדרות',
  'editor.settings_modal.submission': 'שליחה ותגובות',
  'editor.form_settings.submission.editable_submissions': 'תגובות ניתנות לעריכה',
  'editor.form_settings.submission.enable_editable': 'הפעלת עריכת תגובות',
  'editor.form_settings.submission.editable_button_text': 'טקסט כפתור עריכת תגובה',
  'editor.form_settings.submission.advanced_options': 'אפשרויות שליחה מתקדמות',
  'editor.form_settings.submission.collect_partial': 'איסוף תגובות חלקיות',
  'editor.form_settings.submission.save_for_later': 'שמירה והמשך אחר כך',
  'editor.form_settings.submission.collect_ip': 'איסוף כתובות IP',
  'editor.form_settings.submission.destination_section': 'יעד התגובה',
  'editor.form_settings.submission.database_action': 'מה לעשות במסד הנתונים',
  'editor.form_settings.submission.action_update': 'עדכון רשומה קיימת',
  'editor.form_settings.submission.properties_to_check': 'שדות לבדיקה בעדכון',
  'editor.form_settings.submission.clear_empty_fields': 'ניקוי שדות ריקים בעת עדכון',
  'editor.form_settings.submission.retention_title': 'שמירת תגובות',
  'editor.form_settings.submission.retention_toggle': 'מחיקה אוטומטית של תגובות ישנות',
  'editor.form_settings.submission.retention_delete_after': 'מחיקה אחרי',
  'editor.form_settings.submission.retention_exempt_title': 'תגובות חתומות נשמרות תמיד',
  'integrations.email.fields.link_edit_submission_label': 'קישור לעריכת התגובה',
  'editor.field_panel.submission_copy.title': 'שליחת עותק מהטופס',
  'forms.edit_submission_modal.title': 'עריכת תגובה',
  'forms.edit_submission_modal.copy_link': 'העתקת קישור לעריכה',
  'forms.edit_submission_modal.submit': 'שמירת שינויים בתגובה',
  'workspaces.settings.external_file_links.tab_label': 'אבטחה ונתונים',
  'workspaces.settings.external_file_links.title': 'תוקף קישורים לקבצים',
  'workspaces.settings.external_file_links.warning_title': 'כל מי שמחזיק בקישור יכול לפתוח את הקובץ עד לפקיעתו',
  'workspaces.invite_user.roles.readonly': 'קריאה בלבד',
  'dashboard.trash.title': 'אשפה',
  'dashboard.trash.empty_trash': 'ריקון האשפה',
})

/**
 * Words the exported files themselves carry, quoted on the page as the reader
 * will find them in the file. They come from the API's Hebrew messages
 * (api/resources/lang/he/messages.php `form_submission.*`) and evidence texts
 * (api/resources/lang/he/evidence.php), and the test reads each from there.
 */
export const FILE_LABELS = Object.freeze({
  createdAt: 'תאריך יצירה',
  status: 'סטטוס',
  statusCompleted: 'הושלם',
  statusPartial: 'בתהליך',
  itemNumber: 'מספר שורה',
  removedSuffix: '(נמחק)',
  fileName: 'תגובות',
  responseLocked: 'לתגובה הזו יש תיעוד חתימה מוגן, ולכן אי אפשר לשנות את התשובות שלה. כדי לתקן, יש לשלוח תגובה חדשה.',
  ambiguousMatch: 'התשובות שהוזנו אינן מזהות תגובה אחת בלבד. אף תגובה לא שונתה.',
  scopeChanged: 'התגובות או השדות שנבחרו השתנו. יש להתחיל ייצוא חדש.',
  xlsxLimit: 'הייצוא חורג ממגבלת הגודל של Excel. יש לבחור פחות שדות או תגובות, או לייצא כ־CSV או JSON.',
})

/**
 * The demo form in the screenshots: made in a local run of Formy from the
 * business event registration template, with twelve invented registrations.
 * The test reads the question and its options from the template file, and
 * the summary's numbers from these counts, rounded as FormSummaryService
 * rounds them (one decimal, the most chosen first).
 */
export const DEMO_FORM = Object.freeze({
  template: 'business-event-registration-form-template',
  title: 'הרשמה לכנס עסקים קטנים 2026',
  responses: 12,
  summaryQuestion: 'העדפה תזונתית',
  summaryCounts: Object.freeze([
    Object.freeze({ value: 'ללא העדפה מיוחדת', count: 4 }),
    Object.freeze({ value: 'צמחוני', count: 3 }),
    Object.freeze({ value: 'טבעוני', count: 2 }),
    Object.freeze({ value: 'כשרות מהדרין', count: 2 }),
    Object.freeze({ value: 'ללא גלוטן', count: 1 }),
  ]),
})

/** The day the table, phone and summary captures were taken. */
export const SCREENSHOTS_CAPTURED_AT = '2026-10-17'

const demoShare = ({ value, count }) => `${value} ${count} (${Math.round((count / DEMO_FORM.responses) * 1000) / 10}%)`
const demoShares = DEMO_FORM.summaryCounts.map(demoShare)

/**
 * Real screenshots of the product, captured from a local run of Formy with
 * invented demo data. The responses table, the same tab on a phone and a
 * summary card come from DEMO_FORM. The export dialog is the capture SEO
 * plan item #13 made for /features/repeatable-items
 * (data/seo/repeatable-items.js), shown here with its own description: same
 * file, same bytes.
 */
export const SCREENSHOTS = Object.freeze({
  table: Object.freeze({
    webp: '/img/product/responses-and-exports-table-he.webp',
    jpg: '/img/product/responses-and-exports-table-he.jpg',
    width: 1200,
    height: 1395,
    alt: `לשונית ״תגובות״ של טופס הרשמה לכנס ב-Formy, בתצוגת ״סקירה״. מעל הרשימה המעבר ל״טבלת נתונים״, שדה ״חיפוש...״ והכפתורים ״שדות״ ו״ייצוא״. ${DEMO_FORM.responses} תגובות מוצגות מהחדשה לישנה. בכל שורה שם מלא ומתחתיו תאריך ושעה, אימייל, ״טלפון נייד״ עם הקידומת הבינלאומית של ישראל, ובעמודת ״פעולות״ צפייה, ״ייצוא״ ותפריט נוסף.`,
    caption: 'לשונית ״תגובות״ בתצוגת ״סקירה״: שלושה שדות לכל תגובה, מהחדשה לישנה, עם שדה חיפוש, ״שדות״ ו״ייצוא״. השעה ליד כל תגובה מוצגת לפי השעון של המחשב שצופה בה. צילום מסך מהמוצר בהרצה מקומית, עם נתונים בדויים.',
  }),
  phone: Object.freeze({
    webp: '/img/product/responses-and-exports-phone-he.webp',
    jpg: '/img/product/responses-and-exports-phone-he.jpg',
    width: 640,
    height: 834,
    alt: `אותה לשונית ״תגובות״ בטלפון. למעלה שדה ״חיפוש...״, ״שדות״ ו״ייצוא״, ומתחת ${DEMO_FORM.responses} תגובות. כל תגובה היא כרטיס: תאריך ושעה, שם מלא, אימייל, ״טלפון נייד״, הקישור ״לתגובה המלאה״, ובתחתית צפייה, ״ייצוא״ ותפריט נוסף.`,
    caption: 'בטלפון כל תגובה היא כרטיס, עם התאריך, שלושה שדות ו״לתגובה המלאה״. החיפוש, ״שדות״ ו״ייצוא״ נשארים מעל הרשימה. צילום מסך מהמוצר בהרצה מקומית, עם נתונים בדויים.',
  }),
  exportDialog: Object.freeze({
    webp: '/img/product/repeatable-items-export-rows-he.webp',
    jpg: '/img/product/repeatable-items-export-rows-he.jpg',
    width: 960,
    height: 1393,
    alt: 'החלון ״ייצוא תגובות״ ב-Formy. ב״סוג הקובץ״ ארבע אפשרויות, ונבחר ״גיליון Excel · XLSX״; מתחתיו ״טבלת CSV״, ״קובץ JSON״ ו״מסמכי PDF · קובץ ZIP״. ב״שדות לייצוא״ נבחר ״כל שדות התשובה הפעילים״, ומתחתיו ״רק השדות שמוצגים בטבלה״ ו״בחירת שדות״. ב״מבנה השורות״ נבחרה שורה לכל פריט ברשימת המשתתפים במקום ״שורה אחת לכל תגובה״. בתחתית ״ייצוא תגובה אחת״ ו״סגירה״.',
    caption: 'החלון ״ייצוא תגובות״: סוג הקובץ, השדות שייכנסו, ובטופס עם רשימת פריטים גם מבנה השורות. ZIP של קבצים מופיע רק בטופס עם שדה קובץ או חתימה. צילום מסך מהמוצר, עם נתונים בדויים.',
  }),
  summary: Object.freeze({
    webp: '/img/product/responses-and-exports-summary-he.webp',
    jpg: '/img/product/responses-and-exports-summary-he.jpg',
    width: 1200,
    height: 452,
    alt: `כרטיס הסיכום של השאלה ״${DEMO_FORM.summaryQuestion}״ בלשונית ״סיכום״: ${DEMO_FORM.responses} ענו ואף אחד לא דילג. לכל תשובה מספר, אחוז ופס, מהנבחרת ביותר: ${demoShares.slice(0, -1).join(', ')} ו${demoShares.at(-1)}. בפינה שני כפתורים, ״תרשים עמודות״ ו״תרשים עוגה״.`,
    caption: 'כרטיס של שאלה אחת בלשונית ״סיכום״: כמה ענו, כמה דילגו, וכמה בחרו בכל תשובה ובאיזה אחוז. צילום מסך מהמוצר בהרצה מקומית, עם נתונים בדויים.',
  }),
})

/** One more sentence for the page's provenance note (components/global/ContentProvenanceNote.vue). */
export const PROVENANCE_EXTRA = 'התיעוד של Google, ‏Microsoft, ‏Jotform, ‏Typeform, ‏Tally ו-Fillout נקרא באותו יום.'

const L = (key) => {
  const label = UI_LABELS[key]
  if (!label) throw new Error(`Unknown interface label ${key}`)
  return `״${label}״`
}

const F = (key) => {
  const label = FILE_LABELS[key]
  if (!label) throw new Error(`Unknown file label ${key}`)
  return `״${label}״`
}

const number = (value) => new Intl.NumberFormat('he-IL').format(value)

const TIERS = FALLBACK_PLAN_MATRIX.tiers
const TIER_ORDER = FALLBACK_PLAN_MATRIX.tier_order
const TIER_NAMES = Object.freeze({ free: 'Free', lite: 'Lite', basic: 'Basic', pro: 'Pro', enterprise: 'Unlimited (ללא הגבלה)' })
const SHORT_NAMES = Object.freeze({ free: 'Free', lite: 'Lite', basic: 'Basic', pro: 'Pro', enterprise: 'Unlimited' })

const lowestWith = (feature) => TIER_ORDER.find((tier) => TIERS[tier].features[feature] === true)

/** The lowest plan of each gated part, read from the plan matrix the pricing page renders. */
export const PLAN_GATES = Object.freeze({
  summary: SHORT_NAMES[lowestWith('response_summary')],
  editable: SHORT_NAMES[lowestWith('editable_submissions')],
  partial: SHORT_NAMES[lowestWith('partial_submissions')],
  update: SHORT_NAMES[lowestWith('database_fields_update')],
  ip: SHORT_NAMES[lowestWith('ip_tracking')],
  analytics: SHORT_NAMES[lowestWith('analytics')],
  fileUpload: SHORT_NAMES[lowestWith('file_upload')],
  itemLists: SHORT_NAMES[lowestWith('repeatable_groups')],
  team: SHORT_NAMES[lowestWith('team_invites')],
  respondentCopy: SHORT_NAMES[lowestWith('email_advanced_recipients')],
  proIntegrations: SHORT_NAMES[lowestWith('pro_integrations')],
  // The PDF template editor sits behind the analytics gate (PlanPolicy::assertCanViewAnalytics).
  pdfTemplates: SHORT_NAMES[lowestWith('analytics')],
})

const priceText = (tier) => {
  const { monthly, yearly } = TIERS[tier].price
  if (monthly === null || monthly === undefined) return 'לפי הצעת מחיר'
  if (monthly === 0) return '₪0'
  return `₪${number(monthly)} לחודש, או ₪${number(yearly)} לחודש בחיוב שנתי`
}

export const PAGE = Object.freeze({
  title: 'ניהול תגובות לטופס וייצוא לאקסל, CSV ו-PDF',
  description: `ב-Formy רואים את כל התגובות לטופס, מחפשים ומסננים, ומייצאים ל-Excel,‏ CSV,‏ JSON או ZIP של PDF וקבצים, בכל המסלולים. עריכה על ידי הממלא: מ-${PLAN_GATES.editable}.`,
  eyebrow: 'יכולות Formy · תגובות',
  heading: 'ניהול תגובות לטופס: טבלה, סיכום וייצוא לאקסל, CSV ו-PDF',
  breadcrumb: 'תגובות וייצוא',
  answer: `ניהול תגובות לטופס ב-Formy קורה בשתי לשוניות של הטופס. ב${L('forms.show.nav.submissions')} כל תגובה היא שורה: מחפשים בתוך התשובות, מסננים, פותחים תגובה מלאה, עורכים ומוחקים. משם, בכפתור ${L('editor.export.button')}, מורידים את כל התגובות, את המסוננות, את המסומנות או תגובה אחת, כגיליון Excel, טבלת CSV, קובץ JSON, קובץ ZIP עם PDF לכל תגובה, או ZIP של הקבצים שהועלו. ב${L('forms.show.nav.summary')} רואים לכל שאלה כמה בחרו בכל תשובה, ובשדות מספריים ומחושבים גם סכום כולל, ממוצע, מינימום, מקסימום ופילוח לפי חודש או שדה אחר.`,
  statement: `נכון ל-${RESPONSES_AND_EXPORTS_VERIFIED_LABEL}, Formy (פורמי) כוללת את טבלת התגובות, את הייצוא בכל הפורמטים, PDF לכל תגובה ואת הסיכום לפי שאלה בכל המסלולים, גם בחינמי, בלי מגבלה על מספר התגובות. עדכון של תגובה קיימת במקום תגובה כפולה זמין מ-${PLAN_GATES.update}, ועריכה של תגובה על ידי מי שמילא אותה ושמירה של תגובות חלקיות זמינות מ-${PLAN_GATES.partial}, גם בתקופת הניסיון של ${BASIC_TRIAL_DAYS} יום. עד ${number(SYNC_EXPORT_THRESHOLD)} תגובות הקובץ יורד מיד, ומעבר לזה הוא מוכן ברקע.`,
})

/** The short facts beside the opening answer. */
export const QUICK_FACTS = Object.freeze([
  { term: 'איפה', detail: `בעמוד הטופס, בלשוניות ${L('forms.show.nav.submissions')} ו${L('forms.show.nav.summary')}` },
  { term: 'פורמטים', detail: 'Excel ‏(XLSX), CSV, JSON, ‏PDF לתגובה אחת, ZIP עם PDF לכל תגובה, ZIP של הקבצים שהועלו' },
  { term: 'עברית', detail: 'ה-CSV נשמר ב-UTF-8 עם BOM, אז Excel פותח אותו בעברית. גיליון ה-Excel נפתח מימין לשמאל' },
  { term: 'כמה תגובות', detail: `ללא הגבלה על מספר התגובות. גיליון Excel עד ${number(XLSX_LIMITS.cells)} תאים; מעבר לזה CSV או JSON` },
  { term: 'ייצוא גדול', detail: `מעל ${number(SYNC_EXPORT_THRESHOLD)} תגובות, וכל ZIP, מוכנים ברקע עם אחוז התקדמות. נשארים בעמוד עד שהקובץ יורד` },
  { term: 'סיכום', detail: `לכל שאלה: ספירה ואחוזים בגרף; בשדות מספריים ומחושבים גם סכום כולל ופילוח לפי חודש או שדה אחר` },
  { term: 'מסלול', detail: `טבלה, ייצוא, PDF וסיכום בכל המסלולים. עדכון במקום כפילות מ-${PLAN_GATES.update}; עריכה על ידי הממלא ותגובות חלקיות מ-${PLAN_GATES.partial}` },
])

export const SECTION_NAV = Object.freeze([
  { id: 'what', label: 'איפה רואים תגובות' },
  { id: 'howto', label: 'איך מייצאים' },
  { id: 'formats', label: 'הפורמטים' },
  { id: 'columns', label: 'מה יש בקובץ' },
  { id: 'large', label: 'ייצוא גדול' },
  { id: 'summary', label: 'סיכום וגרפים' },
  { id: 'edit', label: 'עריכת תגובה' },
  { id: 'partial', label: 'חלקיות וכפילויות' },
  { id: 'delete', label: 'מחיקה ופרטיות' },
  { id: 'limits', label: 'מגבלות ומסלולים' },
  { id: 'examples', label: 'דוגמאות' },
  { id: 'not', label: 'מה זה לא עושה' },
  { id: 'compare', label: 'בכלים אחרים' },
  { id: 'faq', label: 'שאלות נפוצות' },
])

/** The form page's tabs that deal with responses, and the page that explains each. */
export const TAB_ROWS = Object.freeze([
  {
    tab: UI_LABELS['forms.show.nav.submissions'],
    what: 'כל תגובה בשורה: חיפוש, סינון, פתיחת תגובה מלאה, עריכה, מחיקה וייצוא',
    plan: 'כל המסלולים',
    link: null,
  },
  {
    tab: UI_LABELS['forms.show.nav.summary'],
    what: 'לכל שאלה: כמה ענו, כמה בחרו בכל תשובה; בשדות מספריים ומחושבים גם סכום ופילוח',
    plan: 'כל המסלולים',
    link: null,
  },
  {
    tab: UI_LABELS['forms.show.nav.analytics'],
    what: 'התנועה לטופס: צפיות, אחוז השלמה, זמן מילוי ומקורות',
    plan: `${PLAN_GATES.analytics} ומעלה`,
    link: { to: '/features/form-analytics', label: 'אנליטיקה לטפסים' },
  },
  {
    tab: UI_LABELS['forms.show.nav.integrations'],
    what: 'שליחה אוטומטית של כל תגובה חדשה: מייל, Google Sheets,‏ Webhook ועוד',
    plan: `מייל לכתובת שלכם, Google Sheets ו-Webhook בכל המסלולים; מייל לנמענים נוספים, SMS ו-Google Drive מ-${PLAN_GATES.respondentCopy}; Slack,‏ Discord,‏ Telegram ומורנינג מ-${PLAN_GATES.proIntegrations}`,
    link: { to: '/integrations', label: 'כל החיבורים' },
  },
])

export const WHAT_PARAGRAPHS = Object.freeze([
  `כל תגובה לטופס נשמרת ב-Formy ומופיעה ב${L('forms.show.nav.submissions')} של הטופס, מהחדשה לישנה, ${RESPONSES_PER_PAGE} תגובות בעמוד. במחשב יש שתי תצוגות: ${L('forms.submissions.views.overview')}, שמציגה בכל כרטיס עד שלושה שדות שבחרתם, ו${L('forms.submissions.views.table')}, עם עמודה לכל שדה, שבה מזהה התגובה והפעולות נשארים גלויים בזמן גלילה. בטלפון כל תגובה מוצגת ככרטיס.`,
  `בשדה החיפוש שמעל הטבלה מחפשים טקסט בתוך התשובות, כמו שם, טלפון או מספר הזמנה. החיפוש בודק את מה שנענה, לא את שמות השאלות. בטופס ששומר תגובות חלקיות יש לידו סינון סטטוס: ${L('forms.submissions.status.all')}, ${L('forms.submissions.status.completed')} ו${L('forms.submissions.status.partial')}. בכפתור ${L('forms.submissions.fields.button')} בוחרים אילו שדות מוצגים, באיזה סדר ובאיזה רוחב.`,
  `לחיצה על שורה פותחת את ${L('forms.submissions.view_title')}: כל השדות של התגובה, גם כאלה שלא מוצגים בטבלה וגם שדות שהוסרו מהטופס ויש בהם תשובה, עם חיפוש שדה ומעבר לתגובה הקודמת או הבאה. בתגובה חתומה יש שם גם ${L('forms.submissions.actions.verify_signature')}, ובמסמך שנשלח לסבב חתימות רואים באיזה שלב הוא נמצא.`,
  `כל מי שיש לו גישה לסביבת העבודה רואה את התגובות. חבר צוות בתפקיד ${L('workspaces.invite_user.roles.readonly')} צופה ומייצא, אבל לא עורך ולא מוחק. הזמנת חברי צוות זמינה מ-${PLAN_GATES.team}, לא בתקופת הניסיון.`,
])

/** The export procedure: the visible <ol> and the HowTo structured data. */
export const SETUP_STEPS = Object.freeze([
  {
    name: 'פותחים את התגובות של הטופס',
    text: `ברשימת הטפסים פותחים את הטופס ועוברים ללשונית ${L('forms.show.nav.submissions')}.`,
  },
  {
    name: 'מצמצמים, אם צריך',
    text: 'כדי לייצא רק חלק, מחפשים בשדה החיפוש, מסננים לפי סטטוס או מסמנים שורות בעמוד.',
  },
  {
    name: 'לוחצים ייצוא',
    text: `לוחצים ${L('editor.export.button')} מעל הטבלה, או ${L('forms.submissions.export_selected')} בפס שמופיע כשמסמנים שורות. נפתח החלון ${L('editor.export.title')}.`,
  },
  {
    name: 'בוחרים אילו תגובות',
    text: `ב${L('editor.export.scope')} בוחרים ${L('editor.export.scope_all')}, ואם חיפשתם, סיננתם או סימנתם, גם ${L('editor.export.scope_filtered')} או ${L('editor.export.scope_selected')}. ליד כל אפשרות כתוב כמה תגובות היא כוללת.`,
  },
  {
    name: 'בוחרים סוג קובץ',
    text: `ב${L('editor.export.format')} ברירת המחדל היא ${L('editor.export.formats.xlsx')}. אפשר לבחור גם ${L('editor.export.formats.csv')}, ${L('editor.export.formats.json')}, ${L('editor.export.formats.pdf_zip')}, ובטופס עם שדה קובץ או חתימה גם ${L('editor.export.formats.attachments_zip')}.`,
  },
  {
    name: 'בוחרים שדות, ואת מבנה השורות',
    text: `בגיליון, ב-CSV וב-JSON בוחרים ב${L('editor.export.columns_summary')}: ${L('editor.export.columns_all')}, ${L('editor.export.columns_visible')} או ${L('editor.export.columns_custom')}. בטופס עם רשימת פריטים, בגיליון וב-CSV, בוחרים גם ${L('editor.export.rows_summary')}: ${L('editor.export.rows_response')} או שורה לכל פריט.`,
  },
  {
    name: 'מורידים את הקובץ',
    text: `לוחצים על הכפתור בתחתית החלון, שכתוב בו כמה תגובות ייכללו. עד ${number(SYNC_EXPORT_THRESHOLD)} תגובות הקובץ יורד מיד. מעל זה, וכל קובץ ZIP, מוכן ברקע: החלון מציג אחוזים, וכשמופיע ${L('editor.export.completed_title')} ההורדה אמורה להתחיל לבד, ואם לא, מורידים בקישור שבחלון.`,
  },
])

/** Under the steps: what changes the picture. */
export const SETUP_NOTES = Object.freeze([
  `אפשר לייצא גם תגובה אחת, מתוך ${L('forms.submissions.view_title')} או מתפריט השורה. שם ברירת המחדל היא ${L('editor.export.formats.pdf')}, ואפשר לבחור גם גיליון, CSV,‏ JSON או ZIP של הקבצים שלה.`,
  `סימון ידני של שורות עובד בתוך העמוד שמוצג, עד ${RESPONSES_PER_PAGE} תגובות. לחלק גדול יותר מצמצמים בחיפוש או בסינון ובוחרים ${L('editor.export.scope_filtered')}.`,
  `כל ייצוא הוא של טופס אחד. בשני טפסים, מייצאים כל אחד בנפרד.`,
])

/** One row per format: what the file holds, what it suits, and what to know. */
export const FORMAT_ROWS = Object.freeze([
  {
    id: 'xlsx',
    format: UI_LABELS['editor.export.formats.xlsx'],
    inside: 'שורה לכל תגובה, שורת כותרות מודגשת ומוקפאת, סינון אוטומטי בכל עמודה, והגיליון מימין לשמאל. מספרים, דירוגים, סקאלות ומחוונים נכתבים כמספרים, אז אפשר לסכם עמודה',
    fits: 'פתיחה ב-Excel, סינון, סיכומים, ומסירה לרואה החשבון',
    know: `טלפון נשאר טקסט, עם הקידומת הבינלאומית; מספר זהות וכל מספר עם אפס בהתחלה נשארים טקסט, עם האפס. עד ${number(XLSX_LIMITS.cells)} תאים בקובץ`,
  },
  {
    id: 'csv',
    format: UI_LABELS['editor.export.formats.csv'],
    inside: 'אותן עמודות, מופרדות בפסיקים, בקידוד UTF-8 עם סימן BOM בתחילת הקובץ, כך ש-Excel מזהה את העברית כשפותחים בלחיצה כפולה',
    fits: 'ייבוא למערכת אחרת, וייצוא גדול מדי ל-Excel',
    know: 'בפתיחה בלחיצה כפולה, Excel מוחק אפס בתחילת מספר, וטלפון נייד עם הקידומת הבינלאומית, 12 ספרות, מוצג בכתיב מדעי. לייבוא דרך From Text/CSV ובחירת סוג Text לעמודה, או ייצוא כ-XLSX',
  },
  {
    id: 'json',
    format: UI_LABELS['editor.export.formats.json'],
    inside: 'הערכים כמו שנשמרו, עם הסוג של כל שדה ומזהה יציב לכל שדה ולכל תגובה. התאריך בתקן ISO',
    fits: 'מפתחים וסקריפטים, ייבוא למערכת משלכם',
    know: 'קבצים מופיעים בשם הקובץ, לא כקישור להורדה. אין בו כתובות IP ותיעוד חתימה',
  },
  {
    id: 'pdf',
    format: UI_LABELS['editor.export.formats.pdf'],
    inside: 'תגובה אחת כמסמך, לפי הגדרות ה-PDF של הטופס',
    fits: 'מסמך ללקוח או לתיק',
    know: 'מופיע כשמייצאים תגובה אחת',
  },
  {
    id: 'pdf_zip',
    format: UI_LABELS['editor.export.formats.pdf_zip'],
    inside: 'תיקייה לכל תגובה ובה submission.pdf, וקובץ manifest.jsonl שמפרט מה בארכיון. בתגובה חתומה, או במסמך שעבר סבב חתימות, ה-PDF הוא המסמך החתום',
    fits: 'ארכיון של כל המסמכים',
    know: 'PDF נפרד לכל תגובה, לא מסמך אחד מאוחד. תמיד מוכן ברקע',
  },
  {
    id: 'attachments_zip',
    format: UI_LABELS['editor.export.formats.attachments_zip'],
    inside: 'הקבצים עצמם: קבצים שהועלו ותמונות חתימה, גם משדות מוסתרים ומשדות שהוסרו, בתיקייה לכל תגובה, וקובץ manifest.jsonl',
    fits: 'קורות חיים, קבלות, תמונות ומסמכים שהממלאים העלו',
    know: 'מופיע רק בטופס עם שדה קובץ, חתימה או כתובת עם העלאה. קישור חיצוני שמישהו הדביק לא מורד',
  },
])

export const FORMAT_NOTES = Object.freeze([
  'שם התיקייה של כל תגובה בקובצי ה-ZIP הוא המזהה שבעמודה id בגיליון, כך שאפשר להתאים בין שורה לבין המסמכים והקבצים שלה.',
  'קובץ ZIP לא מושפע מבחירת השדות: ה-PDF נבנה לפי הגדרות ה-PDF של הטופס, וארכיון הקבצים כולל את כל הקבצים של כל תגובה שנבחרה.',
  'בייצוא של ZIP עם PDF, תגובה חתומה נארזת כמסמך החתום כפי שנשמר, אחרי בדיקה שהקובץ זהה לטביעת האצבע שנשמרה לו. תגובה חתומה שנערכה אחרי החתימה לא נארזת כ-PDF, ובקובץ manifest.jsonl שבארכיון רשום שה-PDF שלה הושמט. ובארכיון הקבצים, אם קובץ שהועלה חסר, הייצוא כולו נכשל במקום ליצור ארכיון חסר.',
])

/** What the columns of a spreadsheet, CSV or JSON export hold. */
export const COLUMN_FACTS = Object.freeze([
  {
    term: 'עמודת id',
    detail: 'כל גיליון, CSV ו-JSON מתחילים בעמודה id: מזהה קצר של התגובה, באותיות ובספרות. זה לא המספר שמופיע ליד התגובה בטבלה ב-Formy, אבל זה שם התיקייה שלה בקובצי ה-ZIP.',
  },
  {
    term: 'השעה, ב-UTC',
    detail: `השעה שבה תגובה נשלחה נכתבת בעמודה ${F('createdAt')}, בתבנית שנה-חודש-יום ושעה, בשעון UTC: שעתיים מוקדם משעון ישראל בחורף, ושלוש בקיץ. בטבלה ב-Formy אותה תגובה מוצגת בשעון של המחשב שלכם, וב-JSON התאריך בתקן ISO עם Z בסוף, שמסמן UTC.`,
  },
  {
    term: 'אילו שדות',
    detail: `${L('editor.export.columns_all')} כולל גם שדות שמוסתרים ממי שממלא, כמו ערך שנכנס מקישור, ואת ${L('editor.export.created_at')}. שדה שהוסר מהטופס נכלל רק אם מסמנים אותו ב${L('editor.export.columns_custom')}, ובקובץ מופיע אחרי השם שלו ${F('removedSuffix')}.`,
  },
  {
    term: 'סטטוס',
    detail: `בטופס ששומר תגובות חלקיות, ברירת המחדל כוללת עמודת ${F('status')}, עם ${F('statusCompleted')} או ${F('statusPartial')}.`,
  },
  {
    term: 'קבצים וחתימות',
    detail: `שדה קובץ, חתימה וכתובת עם העלאה נכתבים בגיליון וב-CSV כקישורים להורדה, מופרדים בפסיקים. הקישורים פגים אחרי ${FILE_LINK_HOURS.default} שעות כברירת מחדל. את הקבצים עצמם מורידים ב${L('editor.export.formats.attachments_zip')}.`,
  },
  {
    term: 'רשימת פריטים',
    detail: `כל הפריטים של תגובה נכתבים בתא אחד. בגיליון וב-CSV אפשר לבחור ב${L('editor.export.rows_summary')} שורה לכל פריט: עמודה לכל שאלה בתוך הפריט, עמודת ${F('itemNumber')} מיד אחרי המזהה, ושאר התשובות חוזרות בכל שורה. כך מסננים ומסכמים לפי פריט.`,
  },
  {
    term: 'בחירה מרובה ומטריצה',
    detail: 'בחירה מרובה נכתבת בתא אחד, הערכים מופרדים בפסיקים. מטריצה נכתבת בתא אחד, שורה וערך לכל פריט.',
  },
  {
    term: 'פרמטרי קמפיין',
    detail: `פרמטרי utm ומזהי קליק שנשמרו עם התגובה אפשר להוסיף ב${L('editor.export.columns_custom')}, שם הם מסומנים ${L('editor.export.attribution_field')}.`,
  },
  {
    term: 'נוסחאות',
    detail: 'תשובה שמתחילה באחד הסימנים = + - @ לא תרוץ כנוסחה אצלכם. בגיליון Excel היא נשמרת כתא טקסט, וב-CSV נוסף לפניה גרש. מספר שלילי, וגם טלפון בפורמט בינלאומי שמתחיל בפלוס, נשארים כמו שהם.',
  },
  {
    term: 'מה לא נכנס',
    detail: `${L('forms.submissions.columns.ip_address')} לא נכללת באף ייצוא. היא מופיעה רק בטבלה, וגם זה רק בטופס שמפעיל ${L('editor.form_settings.submission.collect_ip')} (מ-${PLAN_GATES.ip}).`,
  },
])

/** What happens above the immediate-download threshold, and the limits that stop an export. */
export const LARGE_FACTS = Object.freeze([
  `עד ${number(SYNC_EXPORT_THRESHOLD)} תגובות שמתאימות לבחירה, גיליון, CSV ו-JSON יורדים מיד. מעל זה, וכל קובץ ZIP, Formy מכינה את הקובץ ברקע, והחלון מציג כמה אחוזים כבר מוכנים. כתוב שם: ${L('editor.export.background_help')}`,
  `כשהקובץ מוכן מופיע ${L('editor.export.completed_title')}. ההורדה אמורה להתחיל לבד, ואם לא, יש קישור ${L('editor.export.download_again')}. Formy לא שולחת את הקובץ במייל, ולכן נשארים בעמוד עד שהוא יורד.`,
  `רשימת התגובות ננעלת ברגע שהייצוא מתחיל: תגובה שמגיעה בזמן ההכנה לא נכנסת לקובץ. אם תגובה שנבחרה נמחקת באמצע, הייצוא נכשל עם ההודעה ${F('scopeChanged')}, ולא יוצא קובץ חסר.`,
  `גיליון Excel מוגבל ל-${number(XLSX_LIMITS.cells)} תאים, כולל שורת הכותרות, ל-${number(XLSX_LIMITS.cellCharacters)} תווים בתא ול-${XLSX_LIMITS.textMb}MB של טקסט בקובץ כולו. בגיליון של ${XLSX_EXAMPLE_COLUMNS} עמודות זה עד ${number(XLSX_EXAMPLE_RESPONSES)} תגובות. ייצוא שחורג לא נחתך, אלא נכשל עם ההודעה ${F('xlsxLimit')}`,
  `הכנה שנמשכת יותר מ-${EXPORT_TIMEOUT_MINUTES} דקות נעצרת ונכשלת. CSV ו-JSON מקבלים את אותן תגובות בלי מגבלת תאים.`,
])

/** One row per question type: what its card in the summary shows. */
export const SUMMARY_ROWS = Object.freeze([
  {
    type: 'בחירה מרשימה, כפתורי בחירה ובחירה מרובה',
    shows: `כמה בחרו בכל תשובה, ובאיזה אחוז, ב${L('forms.stats.summary.bar_chart')} או ב${L('forms.stats.summary.pie_chart')}`,
  },
  {
    type: 'מספר ושדה מחושב מספרי',
    shows: `סכום כולל, ${L('forms.stats.summary.average')}, ${L('forms.stats.summary.minimum')}, ${L('forms.stats.summary.maximum')} ו${L('forms.stats.summary.breakdown_label')} לפי חודש או שדה אחר`,
  },
  {
    type: 'סקאלה ומחוון',
    shows: `${L('forms.stats.summary.average')}, ${L('forms.stats.summary.minimum')}, ${L('forms.stats.summary.maximum')} ו${L('forms.stats.summary.breakdown_label')}; בלי סכום כולל`,
  },
  {
    type: 'דירוג',
    shows: `${L('forms.stats.summary.average_rating')}, וכמה נתנו כל ציון`,
  },
  {
    type: 'תיבת סימון ומתג',
    shows: 'כמה סימנו, וכמה לא',
  },
  {
    type: 'תאריך',
    shows: 'התאריך המוקדם והמאוחר ביותר שנבחרו בשדה',
  },
  {
    type: 'מטריצה',
    shows: 'לכל שורה, כמה בחרו בכל עמודה',
  },
  {
    type: 'טקסט, מייל, טלפון, קבצים וחתימות',
    shows: `רשימת התשובות, ${SUMMARY_TEXT_PAGE} בכל פעם, עם ${L('forms.stats.summary.view_submission')} ליד כל אחת`,
  },
])

export const SUMMARY_NOTES = Object.freeze([
  `הסיכום נפתח על ${SUMMARY_DEFAULT_MONTHS} החודשים האחרונים. לתגובות ישנות יותר מרחיבים את טווח התאריכים בראש הלשונית.`,
  'הטווח נספר לפי יום בלוח השנה של הצופה; לבעלי טפסים בישראל זה שעון ישראל. בקובץ הייצוא הזמנים עדיין נכתבים ב-UTC.',
  `בטופס ששומר תגובות חלקיות אפשר לסכם ${L('forms.stats.summary.status_all')}, רק ${L('forms.stats.summary.status_completed')} או רק ${L('forms.stats.summary.status_partial')}.`,
  `כשבטווח יש יותר מ-${number(SUMMARY_MAX_RESPONSES)} תגובות, הגרפים מחושבים לפי ${number(SUMMARY_MAX_RESPONSES)} האחרונות, ומופיעה על כך הודעה. ${L('forms.stats.summary.total_submissions')} עדיין סופר את כולן.`,
  'אין חישוב NPS. בשאלת סקאלה מקבלים ממוצע, מינימום ומקסימום, ולא אחוז ממליצים פחות מבקרים. שדות מחושבים מספריים מופיעים בסיכום כמו שדות מספר.',
  'אין ייצוא או קישור שיתוף לסיכום עצמו. מי שצריך את המספרים בקובץ מייצא את התגובות לגיליון.',
])

/** Respondent-side editing: the setup, as the editor names it. */
export const EDIT_STEPS = Object.freeze([
  `בעורך לוחצים ${L('editor.settings_button')}, עוברים ללשונית ${L('editor.settings_modal.submission')}, ובחלק ${L('editor.form_settings.submission.editable_submissions')} מפעילים ${L('editor.form_settings.submission.enable_editable')}.`,
  `אם רוצים, משנים את ${L('editor.form_settings.submission.editable_button_text')}.`,
  'מי שממלא רואה אחרי השליחה כפתור עם הטקסט הזה, ופותח בו את התגובה שלו לעריכה.',
  `כדי שהקישור יגיע גם למייל, מפעילים בהתראת המייל שנשלחת לממלא את ${L('integrations.email.fields.link_edit_submission_label')}. אתם יכולים גם להעתיק אותו בחלון ${L('forms.edit_submission_modal.title')}, בכפתור ${L('forms.edit_submission_modal.copy_link')}.`,
])

export const EDIT_OWNER_PARAGRAPHS = Object.freeze([
  `בכל המסלולים אתם עורכים כל תגובה, ומ-${PLAN_GATES.team} גם חברי הצוות שלא בתפקיד ${L('workspaces.invite_user.roles.readonly')}: בתפריט של השורה או ב${L('forms.submissions.view_title')} לוחצים ${L('forms.submissions.actions.edit')}, משנים ושומרים ב${L('forms.edit_submission_modal.submit')}.`,
  'אם שני אנשים עורכים את אותה תגובה באותו זמן, השמירה של השני נעצרת עם הודעה, ומה שהקליד נשאר בחלון. שום שינוי לא נדרס בשקט. מצד שני, אין במסך היסטוריית גרסאות של תגובה: עריכה מחליפה את התשובות הקודמות.',
])

export const EDIT_NOTES = Object.freeze([
  'הקישור לעריכה הוא מפתח: כל מי שמחזיק בו פותח את התגובה ומשנה אותה, בלי להתחבר. הוא ארוך ואקראי, אבל לא כדאי להעביר אותו הלאה.',
  `תגובה חתומה נעולה לעריכה של מי שמילא אותה. אתם עדיין יכולים לערוך אותה, אבל אחרי שינוי כבר אי אפשר להפיק ממנה PDF חתום, כי החתימה חלה רק על הנוסח שנחתם. תגובה עם תיעוד חתימה מוגן נעולה לעריכה גם בפניכם. ההודעה: ${F('responseLocked')}`,
  'מסמך שנשלח לסבב חתימות נעול לעריכה כל עוד הסבב פתוח, ונשאר נעול אחרי שמישהו בסבב אישר או חתם. שני מקרים פותחים אותו לעריכה שלכם: מישהו בסבב ביקש תיקון, או שהסבב בוטל לפני שמישהו פעל.',
  `כשתגובה שכבר נשלחה נערכת ומשהו בה השתנה, Webhook של הטופס מקבל אותה שוב, עם הכותרת ${WEBHOOK_EVENTS.header}: ${WEBHOOK_EVENTS.updated} ולא ${WEBHOOK_EVENTS.created}, כדי שהמערכת שלכם תעדכן רשומה ולא תיצור חדשה.`,
])

export const PARTIAL_PARAGRAPHS = Object.freeze([
  `בעורך: ${L('editor.settings_button')}, לשונית ${L('editor.settings_modal.submission')}, ${L('editor.form_settings.submission.advanced_options')}, ומפעילים ${L('editor.form_settings.submission.collect_partial')}. זמין מ-${PLAN_GATES.partial}, גם בתקופת הניסיון.`,
  `מילוי שעוד לא נשלח נשמר עם מה שכבר הוקלד, בסטטוס ${L('forms.submissions.status.partial')}. כשהממלא שולח, אותה תגובה עוברת לסטטוס ${L('forms.submissions.status.completed')}. בטבלה מסננים לפי סטטוס, ובייצוא מופיעה עמודת ${F('status')}.`,
  'תגובה חלקית לא שולחת התראות ולא עוברת לחיבורים: מייל, Webhook ו-Google Sheets מקבלים תגובה רק כשהיא נשלחת עד הסוף.',
  `מ-${PLAN_GATES.partial} פועלת כברירת מחדל גם ההגדרה ${L('editor.form_settings.submission.save_for_later')}: משיב בטופס מרובה שלבים או ארוך שומר באמצע ומקבל במייל קישור להמשך. הטיוטה שלו מופיעה בטבלה בסטטוס ${L('forms.submissions.status.partial')} גם כש${L('editor.form_settings.submission.collect_partial')} כבוי, וכמו תגובה חלקית היא לא שולחת התראות עד שהיא נשלחת. כש${L('editor.form_settings.submission.collect_partial')} כבוי, טיוטה כזאת נמחקת לבד אחרי שהקישור להמשך מפסיק לעבוד, ${RESUME_LINK_DAYS} יום אחרי השמירה האחרונה.`,
])

export const UPDATE_PARAGRAPHS = Object.freeze([
  `בלשונית ${L('editor.settings_modal.submission')}, בחלק ${L('editor.form_settings.submission.destination_section')}, בוחרים ב${L('editor.form_settings.submission.database_action')} את ${L('editor.form_settings.submission.action_update')}, ומסמנים ${L('editor.form_settings.submission.properties_to_check')}, למשל מייל או מספר לקוח. זמין מ-${PLAN_GATES.update}.`,
  `כשתגובה אחת בדיוק תואמת לערכים בשדות שבחרתם, היא מתעדכנת במקום שתיווצר תגובה חדשה. כשאין התאמה, נוצרת תגובה חדשה. כשיותר מתגובה אחת תואמת, השליחה נעצרת עם ההודעה ${F('ambiguousMatch')}`,
  `כל שדות הבדיקה חייבים להיות ממולאים. אי אפשר לבדוק לפי שדה מוסתר, ולא לפי שדה קובץ, חתימה, בחירה מרובה, מטריצה או רשימת פריטים. ${L('editor.form_settings.submission.clear_empty_fields')}: כשההגדרה כבויה מתעדכנים רק שדות שמולאו, וכשהיא פועלת שדה שנשאר ריק מוחק את הערך הקודם. תגובה חתומה או בסבב חתימות לא מתעדכנת כך.`,
])

export const DELETE_FACTS = Object.freeze([
  `מוחקים תגובה בתפריט של השורה, ב${L('forms.submissions.actions.delete')}, או כמה תגובות שסימנתם, בפס הבחירה. החלון שואל ${L('forms.submissions.delete_confirm')}`,
  'המחיקה סופית: אין סל מחזור לתגובות ואין שחזור. הקבצים של התגובה נמחקים איתה: מה שהועלה, תמונות החתימה וה-PDF שנוצר לה.',
  `טופס שנמחק עובר ל${L('dashboard.trash.title')} יחד עם התגובות שלו, ואפשר לשחזר את שניהם. ${L('dashboard.trash.empty_trash')} מוחק אותם לצמיתות.`,
  `ב${L('editor.form_settings.submission.retention_title')} מפעילים ${L('editor.form_settings.submission.retention_toggle')} ובוחרים ${L('editor.form_settings.submission.retention_delete_after')}, בימים, שבועות, חודשים או שנים. התקופה נספרת מהעדכון האחרון של כל תגובה, וזה זמין בכל המסלולים. בלי ההגדרה, תגובות נשמרות ללא הגבלת זמן.`,
  `${L('editor.form_settings.submission.retention_exempt_title')}: תגובות שנחתמו, ותגובות שהופקה להן חשבונית ב-Morning, לא נמחקות אוטומטית. אפשר למחוק אותן ידנית.`,
])

export const PRIVACY_FACTS = Object.freeze([
  `קישורים לקבצים בגיליון, ב-CSV ובהתראות פגים אחרי זמן קבוע: ${FILE_LINK_HOURS.default} שעות כברירת מחדל. מנהל סביבת העבודה משנה את זה בהגדרות סביבת העבודה, בלשונית ${L('workspaces.settings.external_file_links.tab_label')}, ב${L('workspaces.settings.external_file_links.title')}: 24 שעות, 3, 7, 14 או 30 ימים. כמו שכתוב שם, ${L('workspaces.settings.external_file_links.warning_title')}.`,
  'עותק מחוץ ל-Formy לא נמחק עם התגובה: קובץ שהורדתם, שורה ב-Google Sheets, מייל שנשלח או קובץ ב-Google Drive. קובץ ייצוא הוא עותק של מידע אישי במחשב שלכם, וההגדרות של Formy לא חלות עליו.',
  `${L('forms.submissions.columns.ip_address')} לא נכללת באף ייצוא, גם כשהטופס אוסף אותה.`,
])

/** One row per plan, read from the plan matrix the pricing page renders. */
export const PLAN_ROWS = Object.freeze(TIER_ORDER.map((tier) => {
  const { features } = TIERS[tier]
  return {
    tier,
    name: TIER_NAMES[tier],
    price: priceText(tier),
    base: features.response_summary ? 'כלול' : 'לא כלול',
    update: features.database_fields_update ? 'כלול' : 'לא כלול',
    editable: features.editable_submissions ? 'כלול' : 'לא כלול',
    partial: features.partial_submissions ? 'כלול' : 'לא כלול',
    ip: features.ip_tracking ? 'כלול' : 'לא כלול',
  }
}))

export const PLAN_NOTE = `טבלת התגובות, הייצוא, ה-PDF והסיכום כלולים בכל המסלולים, בלי מגבלה על מספר התגובות. מסמכים חתומים נספרים לפי המסלול, ותגובות בלי חתימה לא. עדכון במקום כפילות, עריכה על ידי הממלא ותגובות חלקיות כלולים גם בתקופת הניסיון: ${BASIC_TRIAL_DAYS} יום במסלול Basic, שחשבון חינמי יכול להפעיל פעם אחת. שדה קובץ, שהקבצים שלו יוצאים ב-ZIP, זמין מ-${PLAN_GATES.fileUpload}, ורשימת פריטים מ-${PLAN_GATES.itemLists}.`

export const LIMIT_ROWS = Object.freeze([
  { limit: 'מספר תגובות לטופס', value: 'ללא הגבלה, בכל המסלולים' },
  { limit: 'תגובות בעמוד בטבלה', value: `${RESPONSES_PER_PAGE}. סימון ידני עובד בתוך העמוד` },
  { limit: 'הורדה מיידית', value: `עד ${number(SYNC_EXPORT_THRESHOLD)} תגובות. מעל זה, וכל ZIP, הכנה ברקע` },
  { limit: 'זמן הכנה ברקע', value: `עד ${EXPORT_TIMEOUT_MINUTES} דקות` },
  { limit: 'גיליון Excel', value: `${number(XLSX_LIMITS.cells)} תאים כולל הכותרות, ${number(XLSX_LIMITS.cellCharacters)} תווים בתא` },
  { limit: 'CSV ו-JSON', value: 'בלי מגבלת תאים' },
  { limit: 'סיכום לפי שאלה', value: `עד ${number(SUMMARY_MAX_RESPONSES)} התגובות האחרונות בטווח. נפתח על ${SUMMARY_DEFAULT_MONTHS} חודשים` },
  { limit: 'קישורים לקבצים בקובץ', value: `${FILE_LINK_HOURS.default} שעות כברירת מחדל, עד 30 ימים` },
  { limit: 'שמירת תגובות', value: 'ללא הגבלת זמן, או מחיקה אוטומטית אחרי תקופה שבוחרים' },
])

/** Worked cases someone can copy, each on a real template whose fields are named here as the form names them. */
export const EXAMPLES = Object.freeze([
  {
    id: 'event',
    title: 'רשימת משתתפים לאירוע',
    who: 'מארגנת כנס שמקבלת הרשמות בטופס.',
    setup: `כשההרשמה נסגרת: ${L('editor.export.button')}, ${L('editor.export.scope_all')}, ${L('editor.export.formats.xlsx')}.`,
    result: `גיליון מימין לשמאל, עם עמודה ל״טלפון נייד״ שנשמר כטקסט עם הקידומת הבינלאומית, ועמודה ל״העדפה תזונתית״ שמסננים לפיה. ב${L('forms.show.nav.summary')} רואים כמה בחרו בכל העדפה, לפני ההזמנה מהקייטרינג.`,
    template: { to: '/templates/business-event-registration-form-template', label: 'טופס הרשמה לאירוע עסקי' },
  },
  {
    id: 'cv',
    title: 'קורות חיים של מועמדים',
    who: 'עסק שמגייס דרך טופס מועמדות.',
    setup: `${L('editor.export.formats.attachments_zip')} של כל התגובות, ולצידו גיליון Excel. שדה קובץ זמין מ-${PLAN_GATES.fileUpload}.`,
    result: 'תיקייה לכל מועמד ובה הקובץ שהעלה בשדה ״קורות חיים״. שם התיקייה הוא המזהה שבעמודה id בגיליון, אז מוצאים מיד את הפרטים של כל מועמד.',
    template: { to: '/templates/job-application-form-template', label: 'טופס מועמדות לעבודה' },
  },
  {
    id: 'expenses',
    title: 'החזרי הוצאות לחשבות',
    who: 'מנהלת כספים שמקבלת בקשות להחזר.',
    setup: `גיליון Excel לסכומים, ו${L('editor.export.formats.attachments_zip')} לקבלות. שדה קובץ זמין מ-${PLAN_GATES.fileUpload}.`,
    result: `״סכום ההוצאה״ נכתב כמספר, אז נוסחת SUM עובדת בלי המרה. הקבלות מהשדה ״קבלות והוכחות תשלום״ מגיעות ב-ZIP, וב${L('forms.show.nav.summary')} רואים סכום כולל, ממוצע, מינימום, מקסימום ופילוח של הסכומים.`,
    template: { to: '/templates/expense-reimbursement-form-template', label: 'טופס החזר הוצאות' },
  },
  {
    id: 'survey',
    title: 'סקר שביעות רצון',
    who: 'עסק שאוסף משוב מלקוחות.',
    setup: `בלי ייצוא: לשונית ${L('forms.show.nav.summary')}.`,
    result: `לשאלה ״עד כמה היית מרוצה מהחוויה הכוללת?״ רואים כמה בחרו בכל תשובה ובאיזה אחוז, ב${L('forms.stats.summary.bar_chart')} או ב${L('forms.stats.summary.pie_chart')}. את התשובות החופשיות קוראים ברשימה שמתחתיה.`,
    template: { to: '/templates/customer-feedback-and-survey-form-template', label: 'סקר שביעות רצון לקוחות' },
  },
])

/**
 * The fields the examples name, as each template's form names them, with the
 * template file that holds the name. The test reads every one from that file.
 */
export const EXAMPLE_FIELDS = Object.freeze([
  { template: 'business-event-registration-form-template', field: 'טלפון נייד' },
  { template: 'business-event-registration-form-template', field: 'העדפה תזונתית' },
  { template: 'job-application-form-template', field: 'קורות חיים' },
  { template: 'expense-reimbursement-form-template', field: 'סכום ההוצאה' },
  { template: 'expense-reimbursement-form-template', field: 'קבלות והוכחות תשלום' },
  { template: 'customer-feedback-and-survey-form-template', field: 'עד כמה היית מרוצה מהחוויה הכוללת?' },
])

export const NOT_SUPPORTED = Object.freeze([
  'אין הערות פנימיות, תגיות או סטטוס טיפול לתגובה, ואין שיוך של תגובה לחבר צוות.',
  'אין סינון לפי שדה מסוים או לפי תאריך בטבלת התגובות. יש חיפוש חופשי בתוך התשובות וסינון סטטוס; טווח תאריכים יש בלשונית הסיכום.',
  'אין חיפוש או ייצוא של כמה טפסים יחד. כל ייצוא הוא של טופס אחד.',
  'אין ייצוא מתוזמן, ואין קובץ שנשלח במייל כשהוא מוכן.',
  'אין PDF אחד שמאחד כמה תגובות: בקובץ ZIP יש PDF נפרד לכל תגובה.',
  'אין שחזור לתגובה שנמחקה, ואין היסטוריית גרסאות לתגובה שנערכה.',
  'אין חישוב NPS, ואין ייצוא או שיתוף של הסיכום עצמו.',
  'מפתח API אישי (Personal Access Token) לא מגיע לתגובות: בקשה איתו לאחד מנתיבי התגובות, כולל הייצוא ובדיקת הסטטוס של ייצוא, מקבלת 404. להעברה אוטומטית יש Webhook ו-Google Sheets, ועוזר AI שמחובר ב-MCP קורא תגובות שאישרתם.',
  'השעה בקובץ נכתבת בשעון UTC, ולא בשעון ישראל, בזמן שהטבלה ב-Formy מציגה אותה בשעון של המחשב שלכם. אותה תגובה מופיעה בקובץ שעתיים מוקדם יותר בחורף, ושלוש בקיץ.',
])

/**
 * Other tools, from their own documentation, read on the verification date.
 * Each row says only what the vendor's pages state; "לא מתואר" means the page
 * cited does not describe it, not that the tool lacks it.
 */
export const COMPARISON_READ_AT = RESPONSES_AND_EXPORTS_VERIFIED_AT
export const COMPARISON_NOTE = `כל שורה אומרת רק מה שכתוב בתיעוד ובמחירון של הכלי עצמו, כפי שנקראו ב-${RESPONSES_AND_EXPORTS_VERIFIED_LABEL}. ״לא מתואר״ פירושו שהדף שמצוטט לא מתאר את זה, ולא בהכרח שהכלי לא יודע לעשות את זה.`

export const COMPARISON_ROWS = Object.freeze([
  {
    tool: 'Formy',
    view: 'טבלה עם חיפוש וסינון סטטוס, וסיכום לפי שאלה',
    export: 'XLSX,‏ CSV,‏ JSON, ‏ZIP של PDF ו-ZIP של קבצים',
    pdf: 'PDF לכל תגובה, בכל המסלולים',
    partial: `מ-${PLAN_GATES.partial}. לא שולחות התראות ולא עוברות לחיבורים`,
    edit: `קישור עריכה לממלא, מ-${PLAN_GATES.editable}`,
    limits: `ללא הגבלה על מספר התגובות. Excel עד ${number(XLSX_LIMITS.cells)} תאים`,
    sources: [],
  },
  {
    tool: 'Google Forms',
    view: 'Summary,‏ Question ו-Individual בלשונית Responses',
    export: 'CSV, וקישור ל-Google Sheets',
    pdf: 'לא מתואר בדפים שצוטטו',
    partial: 'לא מתוארות. העזרה מתארת שמירה אוטומטית של ההתקדמות אצל מי שממלא',
    edit: 'Allow response editing בהגדרות',
    limits: 'מספטמבר 2026: עד 500 אלף תגובות ו-1GB לטופס. מעל 50 אלף תגובות הסיכום לא מוצג, ומעל 100 אלף הסנכרון ל-Sheets נעצר. מחיקת תגובות לא מוחקת קבצים מצורפים',
    sources: [
      { label: 'Google: View & manage form responses', url: 'https://support.google.com/docs/answer/139706?hl=en' },
      { label: 'Google: Choose where to save form responses', url: 'https://support.google.com/docs/answer/2917686?hl=en' },
      { label: 'Google: Publish & share your form', url: 'https://support.google.com/docs/answer/2839588?hl=en' },
    ],
  },
  {
    tool: 'Microsoft Forms',
    view: 'Responses Overview, ‏More Details לכל שאלה ו-Check individual results',
    export: 'Open results in Excel, חוברת שמתעדכנת ב-OneDrive או ב-SharePoint, או Download a copy',
    pdf: 'הממלא יכול לשמור או להדפיס PDF של התשובות שלו בעמוד התודה',
    partial: 'לא מתוארות',
    edit: 'לא מתוארת בדף ההגדרות',
    limits: 'לא מתוארות בדפים שצוטטו',
    sources: [
      { label: 'Microsoft: Check and share your form results', url: 'https://support.microsoft.com/en-us/forms/check-and-share-your-form-results' },
      { label: 'Microsoft: Adjust your form or quiz settings', url: 'https://support.microsoft.com/en-us/forms/adjust-your-form-or-quiz-settings-in-microsoft-forms' },
    ],
  },
  {
    tool: 'Jotform',
    view: 'Jotform Tables, עם סינון',
    export: 'CSV ו-Excel. קבצים מצורפים ב-ZIP שקישור אליו נשלח במייל',
    pdf: 'Download as PDF: קובץ ZIP של PDF לכל תגובה, שנשלח במייל',
    partial: 'טיוטות של Save and Continue Later, שנמחקות אחרי חודשיים אם לא נשלחו',
    edit: 'Request Update שולח במייל קישור עריכה',
    limits: 'מכסת תגובות חודשית ומכסת תגובות שמורות. לפי Jotform, כשעוברים את המכסה השמורה התגובה הישנה ביותר נמחקת',
    sources: [
      { label: 'Jotform: Download submissions as Excel, CSV, PDF', url: 'https://www.jotform.com/help/73-how-to-download-form-submissions-as-excel-csv-pdf/' },
      { label: 'Jotform: Download the submission files', url: 'https://www.jotform.com/help/356-how-to-download-the-submission-files/' },
      { label: 'Jotform: Incomplete submissions', url: 'https://www.jotform.com/help/753-how-to-view-incomplete-submissions-in-jotform-tables/' },
      { label: 'Jotform: Request submission updates', url: 'https://www.jotform.com/help/how-to-request-submission-updates-in-jotform-tables/' },
      { label: 'Jotform: Account usage and limits', url: 'https://www.jotform.com/help/408-understanding-your-account-usage-and-limits/' },
    ],
  },
  {
    tool: 'Typeform',
    view: 'Results ו-Responses',
    export: 'CSV או XLSX, וקובץ גדול נשלח במייל. File uploads only ב-ZIP',
    pdf: 'לפי Typeform, אין ייצוא של תגובה מלאה כ-PDF. אפשר להדפיס ולשמור כ-PDF',
    partial: 'Capture partial responses after every question במסלולי Growth ו-Enterprise. נשלחות לחיבורים אחרי כ-7 דקות',
    edit: 'לא מתוארת בדפים שצוטטו',
    limits: 'במסלול החינמי רואים ומורידים את כל התגובות, לא רק את 10 האחרונות',
    sources: [
      { label: 'Typeform: Export your responses', url: 'https://help.typeform.com/hc/en-us/articles/360029253572-Export-your-responses' },
      { label: 'Typeform: Capture partial responses', url: 'https://help.typeform.com/hc/en-us/articles/50681134074132-Capture-partial-responses-after-every-question' },
      { label: 'Typeform: Updates to your Free plan', url: 'https://help.typeform.com/hc/en-us/articles/18480888260756-Updates-to-your-Free-plan' },
    ],
  },
  {
    tool: 'Tally',
    view: 'לשונית Submissions. לפי Tally, אין בה עדיין שורת חיפוש',
    export: 'CSV',
    pdf: 'Download PDF לכל תגובה, גם בחינמי',
    partial: 'ב-Tally Pro. לא שולחות התראות במייל ולא עוברות לחיבורים',
    edit: 'לא מתוארת בדפים שצוטטו',
    limits: 'טפסים ותגובות ללא הגבלה בחינמי. מחיקה אוטומטית לפי תקופה ב-Tally Business, לאשפה ל-90 יום',
    sources: [
      { label: 'Tally: Features', url: 'https://tally.so/help/features' },
      { label: 'Tally: Form insights FAQ', url: 'https://tally.so/help/form-insights' },
      { label: 'Tally: PDF from form responses', url: 'https://tally.so/help/create-a-pdf-from-form-responses' },
      { label: 'Tally: Partial submissions', url: 'https://tally.so/help/partial-submissions' },
      { label: 'Tally: Data retention', url: 'https://tally.so/help/submissions-data-retention' },
    ],
  },
  {
    tool: 'Fillout',
    view: 'Results, עם סינון לפי תאריך ומיון',
    export: 'CSV, לפי הסינון',
    pdf: 'הדפסה של תגובה מחלון התגובה',
    partial: 'צפייה בתגובות חלקיות במסלולי Business,‏ Team ו-Enterprise',
    edit: 'לא מתוארת בדפים שצוטטו',
    limits: 'תגובות בחודש: Free 1,000, Starter 2,000, Pro 5,000, ומ-Business ללא הגבלה',
    sources: [
      { label: 'Fillout: View form responses', url: 'https://www.fillout.com/help/view-responses' },
      { label: 'Fillout: Partial submissions', url: 'https://www.fillout.com/help/partial-submissions' },
      { label: 'Fillout: Print a form submission', url: 'https://www.fillout.com/help/print-a-form-submission' },
    ],
  },
])

/** A difference worth stating once, under the comparison table. */
export const COMPARISON_SUMMARY = 'ההבדל העיקרי הוא בארכיונים: ב-Formy גם ZIP של PDF לכל תגובה וגם ZIP של הקבצים יורדים מאותו חלון, בלי לחכות למייל, וכל שורה בגיליון מתאימה לתיקייה בארכיון לפי המזהה שלה. ההבדל השני הוא בכמות: Formy לא מגבילה את מספר התגובות באף מסלול, כמו Tally בחינמי ובשונה מהמכסות של Jotform ושל Fillout, ולא מוחקת תגובות בלי הגדרה שלכם.'

/**
 * Microsoft's own pages behind the CSV tip: Excel drops leading zeros and turns
 * long numbers into scientific notation when it opens data, and its General
 * format shows a number of 12 digits or more that way. An Israeli mobile
 * number with the country code, as a phone field saves it, has 12 digits.
 */
export const EXCEL_SOURCE = Object.freeze({
  publisher: 'Microsoft',
  title: 'Keeping leading zeros and large numbers',
  url: 'https://support.microsoft.com/en-us/excel/keeping-leading-zeros-and-large-numbers',
  formats: Object.freeze({
    title: 'Available number formats in Excel',
    url: 'https://support.microsoft.com/en-us/excel/get-started/available-number-formats-in-excel',
  }),
  says: 'לפי Microsoft, כש-Excel פותח נתונים הוא מוחק אפסים בתחילת מספר וממיר מספרים ארוכים לכתיב מדעי, ובתבנית הכללית שלו מספר של 12 ספרות ומעלה מוצג כך. Microsoft ממליצה לייבא דרך Data ואז From Text/CSV, ולסמן את העמודה כ-Text.',
})

export const FAQ_ITEMS = Object.freeze([
  {
    question: 'איפה רואים את התשובות לטופס ב-Formy?',
    answer: `בעמוד הטופס, בלשונית ${L('forms.show.nav.submissions')}: כל תגובה בשורה, עם חיפוש בתוך התשובות ופתיחה של תגובה מלאה. בלשונית ${L('forms.show.nav.summary')} רואים את התשובות מסוכמות לפי שאלה. שתיהן בכל המסלולים.`,
  },
  {
    question: 'איך מייצאים את התגובות לאקסל?',
    answer: `בלשונית ${L('forms.show.nav.submissions')} לוחצים ${L('editor.export.button')}, בוחרים אילו תגובות ובוחרים ${L('editor.export.formats.xlsx')}, שהוא ברירת המחדל. עד ${number(SYNC_EXPORT_THRESHOLD)} תגובות הקובץ יורד מיד; מעבר לזה הוא מוכן ברקע תוך כדי שנשארים בעמוד.`,
  },
  {
    question: 'צריך Google Sheets כדי לקבל קובץ Excel?',
    answer: 'לא. הייצוא ל-Excel ול-CSV הוא ישיר, מטבלת התגובות. חיבור ל-Google Sheets מתאים כשרוצים שכל תגובה חדשה תיכתב לגיליון מעצמה.',
  },
  {
    question: 'העברית נשמרת כשפותחים את ה-CSV באקסל?',
    answer: 'כן. ה-CSV נשמר ב-UTF-8 עם סימן BOM, ו-Excel מזהה לפיו את העברית גם בלחיצה כפולה. המספרים הם שצריכים תשומת לב: בלחיצה כפולה Excel מוחק אפס בתחילת מספר, ומציג טלפון נייד עם הקידומת הבינלאומית בכתיב מדעי. כדי שיישארו כמו שהם, ייצאו כ-XLSX או ייבאו את ה-CSV עם עמודת טקסט.',
  },
  {
    question: 'מה ההבדל בין XLSX ל-CSV?',
    answer: `ב-XLSX הגיליון מימין לשמאל, עם כותרות מוקפאות וסינון, מספרים כתאי מספר וטלפונים כטקסט, עד ${number(XLSX_LIMITS.cells)} תאים. CSV הוא טבלה פשוטה בלי מגבלת תאים, שמתאימה לייבוא למערכת אחרת.`,
  },
  {
    question: 'אפשר לייצא רק חלק מהתגובות?',
    answer: `כן: ${L('editor.export.scope_filtered')} אחרי חיפוש או סינון, ${L('editor.export.scope_selected')} אחרי סימון שורות, או תגובה אחת מתוך ${L('forms.submissions.view_title')}. אפשר גם לבחור אילו שדות ייכנסו.`,
  },
  {
    question: 'איך מורידים PDF של כל התגובות?',
    answer: `בוחרים ${L('editor.export.formats.pdf_zip')}: קובץ ZIP עם PDF נפרד לכל תגובה. תגובה אחת מורידים כ${L('editor.export.formats.pdf')}. זה כלול בכל המסלולים; מה נכנס ל-PDF נקבע בהגדרות ה-PDF של הטופס, ותבנית PDF בעיצוב משלכם זמינה מ-${PLAN_GATES.pdfTemplates}.`,
  },
  {
    question: 'איך מורידים את כל הקבצים שהועלו בטופס?',
    answer: `בוחרים ${L('editor.export.formats.attachments_zip')}. בארכיון יש תיקייה לכל תגובה ובה הקבצים עצמם, כולל תמונות חתימה, ולא רשימת קישורים. האפשרות מופיעה כשבטופס יש שדה קובץ או חתימה.`,
  },
  {
    question: 'למה השעה בקובץ שונה מהשעה בטבלה?',
    answer: `כי ${F('createdAt')} בקובץ נכתב בשעון UTC, שמוקדם משעון ישראל בשעתיים בחורף ובשלוש בקיץ. הטבלה ב-Formy מציגה את אותה שעה לפי השעון של המחשב שלכם.`,
  },
  {
    question: 'כמה תגובות אפשר לייצא?',
    answer: `אין מגבלה על מספר התגובות. מעל ${number(SYNC_EXPORT_THRESHOLD)} הקובץ מוכן ברקע, עד ${EXPORT_TIMEOUT_MINUTES} דקות. גיליון Excel מוגבל ל-${number(XLSX_LIMITS.cells)} תאים, ומעבר לזה מייצאים כ-CSV או JSON.`,
  },
  {
    question: 'אפשר שמי שמילא את הטופס יתקן את התשובות אחרי השליחה?',
    answer: `כן, מ-${PLAN_GATES.editable}: מפעילים ${L('editor.form_settings.submission.enable_editable')}, ומי שממלא מקבל כפתור עריכה אחרי השליחה, ואם הפעלתם, גם קישור במייל. תגובה חתומה נעולה לעריכה.`,
  },
  {
    question: 'אני יכול לערוך תגובה בעצמי?',
    answer: `כן, בכל המסלולים: ${L('forms.submissions.actions.edit')} בתפריט השורה או בפרטי התגובה. לא בתגובה עם תיעוד חתימה מוגן, לא במסמך שנמצא בסבב חתימות (אלא אם ביקשו בו תיקון), ולא בתפקיד ${L('workspaces.invite_user.roles.readonly')}. בתגובה חתומה רגילה אפשר לערוך, אבל אחרי זה אין לה PDF חתום.`,
  },
  {
    question: 'איך רואים מי התחיל למלא ולא סיים?',
    answer: `מפעילים ${L('editor.form_settings.submission.collect_partial')}, מ-${PLAN_GATES.partial}. מילוי שלא נשלח מופיע בטבלה בסטטוס ${L('forms.submissions.status.partial')}, עם מה שכבר הוקלד. הוא לא שולח התראות.`,
  },
  {
    question: 'אפשר לשחזר תגובה שנמחקה?',
    answer: `לא. מחיקה של תגובה סופית, וגם הקבצים שלה נמחקים. רק טופס שלם עובר ל${L('dashboard.trash.title')}, יחד עם התגובות שלו, ואפשר לשחזר אותו משם.`,
  },
  {
    question: 'יש גרפים וסיכום לתשובות?',
    answer: `כן, בלשונית ${L('forms.show.nav.summary')}, בכל המסלולים: לכל שאלה כמה בחרו בכל תשובה, ב${L('forms.stats.summary.bar_chart')} או ב${L('forms.stats.summary.pie_chart')}, ובשדות מספריים ומחושבים גם סכום כולל, ממוצע, מינימום, מקסימום ופילוח לפי חודש או שדה אחר. אין חישוב NPS.`,
  },
  {
    question: 'מי שמילא יכול לקבל עותק של התשובות שלו?',
    answer: `כן, מ-${PLAN_GATES.respondentCopy}: בעורך, בשדה האימייל של הטופס, מפעילים ${L('editor.field_panel.submission_copy.title')}, ואחרי השליחה נשלח עותק PDF של התגובה לכתובת שהוזנה בשדה. בכל המסלולים אפשר גם להציג בעמוד התודה כפתור להורדת ה-PDF.`,
  },
  {
    question: 'אפשר למשוך תגובות דרך ה-API?',
    answer: `לא עם מפתח API: בקשה עם מפתח API אישי לכל נתיב של תגובות, כולל הייצוא ובדיקת הסטטוס שלו, מקבלת 404. כל תגובה חדשה מגיעה למערכת שלכם ב-Webhook או ב-Google Sheets, ועוזר AI שמחובר ב-MCP יכול לקרוא עד ${MCP_RESPONSES_PER_REQUEST} תגובות בכל בקשה, מהשדות שאישרתם.`,
  },
  {
    question: 'חבר צוות בתפקיד קריאה בלבד יכול לייצא?',
    answer: `כן. חבר בתפקיד ${L('workspaces.invite_user.roles.readonly')} רואה את התגובות ומייצא אותן, אבל לא עורך ולא מוחק. הזמנת חברי צוות זמינה מ-${PLAN_GATES.team}, לא בתקופת הניסיון.`,
  },
])

/** "Further reading" links at the end of the page. Each owns the job it names. */
export const RELATED_LINKS = Object.freeze([
  { to: '/features/pdf-export', label: 'PDF מכל תגובה: מה נכנס ואיך הוא נראה' },
  { to: '/features/email-notifications', label: `התראות מייל ועותק למי שמילא (מ-${PLAN_GATES.respondentCopy})` },
  { to: '/features/save-and-resume', label: 'שמירה והמשך מילוי' },
  { to: '/features/form-analytics', label: 'אנליטיקה לטפסים: צפיות ואחוז השלמה' },
  { to: '/features/google-sheets-integration', label: 'כל תגובה לשורה ב-Google Sheets' },
  { to: '/features/repeatable-items', label: 'רשימת פריטים בטופס' },
  { to: '/features/privacy-compliance', label: 'פרטיות בטפסים' },
  { to: '/features/unlimited-responses', label: 'מה נספר במכסה' },
  { to: '/features/webhooks', label: 'Webhook לכל תגובה' },
  { to: '/features/ai-assistants', label: 'לשאול את ChatGPT או Claude על התגובות' },
  { to: '/integrations', label: 'כל החיבורים של Formy' },
])
