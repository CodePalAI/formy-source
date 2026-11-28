/**
 * @fileoverview /features/ai-assistants: connecting Claude, ChatGPT, Cursor,
 * VS Code (GitHub Copilot) or Claude Code to a Formy account through Formy's
 * MCP server, and what an assistant can and cannot do there today.
 *
 * Capability manifest id `connect-ai-assistants`
 * (client/data/capability-knowledge/account.js). No plan gate: the only gate is
 * the deployment switch `mcp`, on in production. Limits: api/config/mcp.php and
 * api/config/mcp-operations.php. The assistants Formy accepts:
 * infra/terraform/mcp-client-profiles.json and client/lib/mcp/vendors.js.
 *
 * What production exposes was first checked on 2026-10-16 against release
 * 5d456de9a: the live OAuth discovery documents, the unauthenticated 401
 * challenge, and an aggregate read-only reading of the production configuration
 * (infra/prod-readonly/snippets/mcp-adoption.php). Production has run native
 * entitlement authority generation 1 since the drained activation on
 * AI_ASSISTANTS_VERIFIED_AT (docs/development/mcp-generation-one-activation.mdx,
 * whose "Verify" steps list the tools and run a draft from creation to
 * publishing in production), so the draft-authoring and publishing tools are
 * offered to a connection whose consent grants them:
 * - formy_create_draft creates one blank, unpublished draft
 *   (docs/development/mcp-blank-creation.mdx);
 * - formy_apply_form_changes edits a draft within the slice the "Implemented
 *   variant inventory" of docs/development/mcp-form-authoring.mdx lists, and
 *   refuses any form that is not a draft;
 * - formy_change_form_visibility publishes or unpublishes, only after the
 *   owner approves in Formy (docs/development/mcp-form-lifecycle.mdx).
 * Editing a published form is not offered, so the page says so plainly.
 * test/unit/ai-assistants-page.test.ts fails if that switch, a limit, a
 * quoted label or the assistant list changes, before the page says something
 * untrue.
 *
 * Steps inside the assistants follow each vendor's own documentation, read on
 * 2026-10-16 (VENDOR_SOURCES). Vendor screens change often; the page dates them.
 *
 * Formy's consent screen opens on one choice since 2026-10-17
 * (pages/settings/mcp/consent.vue, components/mcp/McpSimpleConsent.vue): forms
 * only or forms and responses, over the forms the owner ticks or a whole
 * workspace. The per-permission, per-field editor sits behind "הגדרות
 * מתקדמות", and only there can the owner grant the draft and publishing
 * permissions (neither one-screen choice includes them). SETUP_STEPS,
 * ACCESS_POINTS and the FAQ describe that screen.
 *
 * Brief and claims ledger: docs/seo/briefs/features/ai-assistants.md.
 * Author: Tomer Gal (CTO). Approval: approved by Tomer Gal (CTO) — standing
 * approval, 2026-10-16.
 */

export const AI_ASSISTANTS_PATH = '/features/ai-assistants'

/** The page's manifest ids (page provenance). */
export const AI_ASSISTANTS_CAPABILITIES = Object.freeze(['connect-ai-assistants'])

/** First published (the day the page went live), and the day every fact below was last checked against production. */
export const AI_ASSISTANTS_PUBLISHED_AT = '2026-10-17'
export const AI_ASSISTANTS_VERIFIED_AT = '2026-11-12'
export const AI_ASSISTANTS_VERIFIED_LABEL = '12 בנובמבר 2026'

/**
 * The day the page last changed in substance: on 2026-11-12, the day production
 * switched to native entitlement authority generation 1, it stopped calling the
 * connection read-only and added creating, editing and publishing drafts. The
 * facts the page states were checked on AI_ASSISTANTS_VERIFIED_AT (page
 * provenance reads that date); the visible "עודכן לאחרונה" and the WebPage
 * dateModified follow this one.
 */
export const AI_ASSISTANTS_UPDATED_AT = '2026-11-12'
export const AI_ASSISTANTS_UPDATED_LABEL = '12 בנובמבר 2026'

/**
 * Real screenshots of the product, captured on 2026-10-17 from a local run of
 * Formy (the seo-geo-integration trunk, 152501d66) with invented demo data: the
 * account ״נועה כהן״, the workspace ״סטודיו לסדנאות״ and its form ״משוב על
 * הסדנה״, and a synthetic OAuth client, ״עוזר AI לדוגמה״, registered on that
 * local install. No Claude or ChatGPT account was used and no vendor was
 * contacted: the demo client's callback was answered inside the test browser.
 * The local install was set up like production for these screens: the same
 * server address in the guide (https://formy.co.il/mcp), the same 17 scopes,
 * and the read-only state production had then (draft authoring off), so any
 * intro or example request a capture shows is the read-only one; the steps
 * and labels the alt texts quote did not change with generation 1. Metadata is
 * stripped. /img/** is cached as immutable, so new bytes need new file names.
 * The connection guide is the page's hero and its primaryImageOfPage.
 *
 * `consent` is the one-screen consent the page opens on since the 2026-10-17
 * fix, captured that evening (23:28–23:40) from this change's own branch with
 * the repository's MCP live harness (scripts/mcp-live): a private PostgreSQL
 * cluster, Laravel behind a loopback HTTPS gateway, and `nuxt dev`. Same
 * invented account and workspace; the synthetic client registered itself by
 * dynamic registration with the same 17 scopes, signed in with PKCE and a real
 * two-factor login, and its loopback callback was answered inside the test
 * browser, so nothing reached a vendor. `scope` shows the permission editor,
 * which is now that screen's advanced settings; the editor itself did not
 * change. The old review-step screenshot was removed the same day.
 */
export const SCREENSHOTS_CAPTURED_AT = '2026-10-17'
export const SCREENSHOTS_CAPTURED_LABEL = '17 באוקטובר 2026'
export const DEMO_ACCOUNT = Object.freeze({
  name: 'נועה כהן',
  workspace: 'סטודיו לסדנאות',
  form: 'משוב על הסדנה',
  fields: Object.freeze(['שביעות רצון', 'מה היה הכי מועיל?']),
  client: 'עוזר AI לדוגמה',
})

const SCREENSHOT_NOTE = 'צילום מסך מהמוצר, מהתקנה מקומית של Formy עם נתונים בדויים.'
const DEMO_CLIENT_NOTE = `״${DEMO_ACCOUNT.client}״ הוא יישום הדגמה שנרשם בהתקנה המקומית; כשמחברים את Claude או את ChatGPT, מופיע כאן השם שלהם.`

export const SCREENSHOTS = Object.freeze({
  guide: Object.freeze({
    webp: '/img/product/ai-assistants-connect-guide-he.webp',
    jpg: '/img/product/ai-assistants-connect-guide-he.jpg',
    width: 1200,
    height: 1565,
    alt: 'הדף ״חיבורי ה-AI שלכם״ בהגדרות של Formy, לפני החיבור הראשון: חמישה עוזרים לבחירה, Claude, ChatGPT, Cursor, VS Code ו-Claude Code, ו-Claude מסומן. מתחת, שישה שלבים לחיבור Formy ל-Claude, עם הכתובת https://formy.co.il/mcp וכפתור העתקה, וההודעה ״מחכים לחיבור. הדף יתעדכן לבד ברגע שתאשרו גישה.״',
    caption: `הדף ״חיבורי ה-AI שלכם״ לפני החיבור הראשון: בוחרים עוזר ומקבלים את השלבים שלו, עם הכתובת להעתקה. ${SCREENSHOT_NOTE}`,
  }),
  chatgpt: Object.freeze({
    webp: '/img/product/ai-assistants-chatgpt-guide-he.webp',
    jpg: '/img/product/ai-assistants-chatgpt-guide-he.jpg',
    width: 1000,
    height: 1053,
    alt: 'השלבים לחיבור Formy ל-ChatGPT בדף חיבורי ה-AI: מה צריך בחשבון ChatGPT, ואחר כך חמישה שלבים, Plugins ו-Add custom MCP server, הכתובת תחת Connection עם אימות OAuth, הסימון I understand and want to continue והכפתור Create as a plugin, והקלדת @ בשיחה חדשה. בתחתית הערה על מצב המפתחים בחשבונות שעדיין מציגים את המסכים הקודמים.',
    caption: `השלבים ל-ChatGPT כפי ש-Formy מציגה אותם בהגדרות. ${SCREENSHOT_NOTE}`,
  }),
  consent: Object.freeze({
    webp: '/img/product/ai-assistants-consent-choice-he.webp',
    jpg: '/img/product/ai-assistants-consent-choice-he.jpg',
    width: 900,
    height: 1470,
    alt: `המסך ״חיבור יישום ל-Formy״ אחרי ״בדיקת בקשת החיבור״: היישום ״${DEMO_ACCOUNT.client}״ מבקש גישה לחשבון Formy של ״${DEMO_ACCOUNT.name}״. תחת ״מה ${DEMO_ACCOUNT.client} יוכל לראות״ מסומנת האפשרות ״את הטפסים בלבד״, שמות הטפסים, השאלות והשדות בלי התגובות, ולצדה ״את הטפסים ואת התגובות״. תחת ״באילו טפסים״, בסביבת העבודה ״${DEMO_ACCOUNT.workspace}״, נבחר ״רק הטפסים שאסמן״ ומסומן רק הטופס ״${DEMO_ACCOUNT.form}״ מתוך שניים. מתחת כתוב ״${DEMO_ACCOUNT.client} יוכל לקרוא את השאלות והשדות של הטפסים שסימנתם, בלי התגובות.״ ו״הוא לא יוכל לשנות, לפרסם, למחוק או לשלוח דבר.״, ואחריהם ״הגדרות מתקדמות״ סגור, הכפתורים ״אישור החיבור״ ו״דחיית החיבור״, ו״פרטים טכניים על הבקשה״ סגור.`,
    caption: `המסך שנפתח כשמחברים עוזר: בוחרים אם יראה את הטפסים בלבד או גם את התגובות, מסמנים טפסים ומאשרים. כאן טופס אחד, לקריאה בלבד. ${DEMO_CLIENT_NOTE} ${SCREENSHOT_NOTE}`,
  }),
  scope: Object.freeze({
    webp: '/img/product/ai-assistants-consent-scope-he.webp',
    jpg: '/img/product/ai-assistants-consent-scope-he.jpg',
    width: 900,
    height: 1461,
    alt: `ההגדרות המתקדמות במסך האישור של Formy, הגישה לסביבת העבודה ״${DEMO_ACCOUNT.workspace}״: בקבוצה ״קריאה וחשיפת מידע״ מסומנות רק ״קריאת הגשות של משיבים״ ו״קריאת מידע רגיש בגבולות שנבחרו״, עם אזהרה שההרשאות האלה עשויות לחשוף נתוני משיבים. בגבולות הטפסים נבחר ״רק הטפסים שאבחר״ והטופס ״${DEMO_ACCOUNT.form}״, ובשדות ״רק השדות שאבחר״ עם ״${DEMO_ACCOUNT.fields[0]}״ ו״${DEMO_ACCOUNT.fields[1]}״ בלבד.`,
    caption: `ב״הגדרות מתקדמות״ בוחרים כל הרשאה בנפרד ואפשר להגביל טופס לשדות מסוימים. כאן נבחרו טופס אחד ושני שדות שלו. ${SCREENSHOT_NOTE}`,
  }),
  connection: Object.freeze({
    webp: '/img/product/ai-assistants-connection-he.webp',
    jpg: '/img/product/ai-assistants-connection-he.jpg',
    width: 1200,
    height: 792,
    alt: `חיבור פעיל בדף ״חיבורי ה-AI שלכם״: היישום ״${DEMO_ACCOUNT.client}״ במצב ״מחובר״, עם מועד מתן ההסכמה, ״שימוש אחרון: טרם נעשה שימוש״, תוקף ההסכמה וגרסת ההסכמה, הקישור ״הצגת הגישה המדויקת״ והכפתורים ״צמצום הגישה״ ו״ניתוק״.`,
    caption: `כל חיבור מופיע בדף עם מועד האישור, השימוש האחרון ותוקף ההסכמה, ואפשר לצמצם אותו או לנתק. ${DEMO_CLIENT_NOTE} ${SCREENSHOT_NOTE}`,
  }),
})

/** Production's protected resource (infra/terraform/service_common.tf mcp_resource_url). */
export const MCP_SERVER_URL = 'https://formy.co.il/mcp'

/** Where an owner connects, reviews and disconnects assistants. */
export const MCP_SETTINGS_PATH = '/settings/mcp'
export const MCP_SETTINGS_URL = 'https://formy.co.il/settings/mcp'

/** Discovery documents a developer can check (RFC 9728 and RFC 8414). */
export const MCP_DISCOVERY = Object.freeze({
  protectedResource: 'https://formy.co.il/.well-known/oauth-protected-resource/mcp',
  authorizationServer: 'https://formy.co.il/.well-known/oauth-authorization-server',
})

/**
 * Limits the page states, from api/config/mcp.php and
 * api/config/mcp-operations.php. The test reads both files.
 */
export const MCP_LIMITS = Object.freeze({
  connectionsPerUser: 25, // oauth.max_connections_per_user
  workspacesPerConnection: 25, // oauth.max_workspaces
  formsPerWorkspace: 100, // oauth.max_forms_per_workspace
  fieldsPerForm: 200, // oauth.max_fields_per_form
  consentDays: 90, // oauth.consent_seconds
  refreshIdleDays: 7, // oauth.refresh_idle_seconds
  refreshAbsoluteDays: 30, // oauth.refresh_absolute_seconds
  consentRequestMinutes: 10, // oauth.authorization_request_seconds
  requestsPerUserPerMinute: 120, // runtime.requests_per_user_per_minute
  requestsPerConnectionPerMinute: 60, // runtime.requests_per_connection_per_minute
  responsesPerRequest: 50, // transport.limits.max_page_size, DataSchemas limit
  exportRows: 500, // artifacts.limits.rows
  exportRetentionMinutes: 60, // artifacts.limits.retention_seconds
  approvalMinutes: 15, // mcp-operations.php approval_seconds
})

/**
 * Formy interface labels the page quotes, keyed by their i18n path in
 * client/i18n/lang/he.json. The page writes them from this map so each is
 * spelled one way, and the test compares every one with he.json.
 */
export const UI_LABELS = Object.freeze({
  'mcp.settings_label': 'חיבורי AI ‏(MCP)',
  'mcp.manage_connections': 'ניהול חיבורים',
  'mcp.connections_title': 'חיבורי ה-AI שלכם',
  'mcp.consent_title': 'חיבור יישום ל-Formy',
  'mcp.review_request': 'בדיקת בקשת החיבור',
  'mcp.simple.level_structure': 'את הטפסים בלבד',
  'mcp.simple.level_responses': 'את הטפסים ואת התגובות',
  'mcp.simple.some_forms': 'רק הטפסים שאסמן',
  'mcp.simple.advanced': 'הגדרות מתקדמות',
  'mcp.approve_connection': 'אישור החיבור',
  'mcp.deny': 'דחיית החיבור',
  'mcp.reduce_access': 'צמצום הגישה',
  'mcp.disconnect': 'ניתוק',
  'mcp.view_access': 'הצגת הגישה המדויקת',
  'mcp.connect.add_cursor': 'הוספה ל-⁠Cursor',
  'mcp.connect.add_vscode': 'הוספה ל-⁠VS Code',
  'mcp.grants.workspaces_read': 'קריאת מידע על סביבות עבודה',
  'mcp.grants.forms_metadata_read': 'קריאת מבנה ופרטי טפסים, ללא תגובות',
  'mcp.grants.submissions_read': 'קריאת הגשות של משיבים',
  'mcp.grants.submissions_aggregate': 'קריאת נתוני הגשות מצטברים',
  'mcp.grants.data_sensitive_read': 'קריאת מידע רגיש בגבולות שנבחרו',
  'mcp.grants.integrations_read': 'קריאת מידע על אינטגרציות',
  'mcp.grants.forms_drafts_write': 'יצירה ועריכה של טיוטות טפסים',
  'mcp.grants.forms_publish': 'פרסום טפסים',
  'mcp.grants.operations_read': 'קריאת סטטוס פעולות מואצלות',
  'mcp.categories.domain': 'יכולות Formy',
  'mcp.all_forms': 'גישה לכל סביבת העבודה',
  'mcp.select_forms': 'רק הטפסים שאבחר',
  'mcp.select_fields': 'רק השדות שאבחר',
  'mcp.all_fields': 'כל השדות בטופס',
})

/** A Formy label, quoted from UI_LABELS. */
const label = (key) => {
  const value = UI_LABELS[key]
  if (!value) throw new Error(`Unknown Formy label ${key}`)
  return value
}

/*
 * Text with interface labels. A step is a list of parts: a plain string, an
 * English label from another product ({ ui }), a Formy label ({ formy }), or a
 * command or address ({ code }). The page renders labels and code
 * left-to-right where they need it; partsToText() flattens them for
 * structured data.
 */
const ui = (text) => Object.freeze({ ui: text })
const formy = (key) => Object.freeze({ formy: label(key) })
const code = (text) => Object.freeze({ code: text })

export function partsToText(parts) {
  return parts.map((part) => {
    if (typeof part === 'string') return part
    if (part.ui) return `"${part.ui}"`
    if (part.formy) return `"${part.formy}"`
    return part.code
  }).join('').replace(/\s+/g, ' ').trim()
}

export const PAGE = Object.freeze({
  breadcrumb: 'חיבור ChatGPT ו-Claude',
  eyebrow: 'יכולות Formy · חיבורי AI ‏(MCP)',
  heading: 'חיבור ChatGPT ו-Claude לטפסים ולתגובות שלכם',
  title: 'חיבור ChatGPT ו-Claude דרך MCP לטפסים ולתגובות',
  description: 'מחברים את Claude, את ChatGPT, את Cursor או את VS Code לשרת ה-MCP של Formy, שואלים בעברית על הטפסים והתגובות ויוצרים טיוטות של טפסים. בכל המסלולים, גם בחינמי.',
  answer: 'מערכת הטפסים Formy מפעילה שרת MCP בכתובת https://formy.co.il/mcp. מוסיפים אותו ב-Claude, ב-ChatGPT, ב-Cursor, ב-VS Code (עם GitHub Copilot) או ב-Claude Code, מתחברים לחשבון Formy ובוחרים בדיוק לאילו סביבות עבודה, טפסים ושדות העוזר ייגש ומה מותר לו לעשות. אחר כך שואלים אותו בעברית אילו טפסים יש לכם, מה כל טופס שואל ומה עולה מהתגובות, ואם נתתם לו הרשאה, גם מבקשים ממנו ליצור טיוטה של טופס ולערוך אותה.',
  statement: 'החיבור זמין בכל המסלולים של Formy, כולל החינמי, ולא דורש מפתח API. העוזר יוצר ועורך רק טיוטות, ורק אם נתתם לו הרשאה לכך. טופס שכבר פורסם הוא לא עורך, ופרסום מחכה לאישור שלכם ב-Formy.',
})

export const QUICK_FACTS = Object.freeze([
  { term: 'כתובת השרת', detail: MCP_SERVER_URL, ltr: true },
  { term: 'עוזרים שאפשר לחבר', detail: 'Claude, ChatGPT, Cursor, VS Code עם GitHub Copilot, Claude Code' },
  { term: 'התחברות', detail: 'OAuth: מתחברים ל-Formy בחלון שהעוזר פותח ומאשרים. בלי מפתח API.' },
  { term: 'מה העוזר קורא', detail: 'רק את הטפסים שבחרתם, וכברירת מחדל רק את המבנה שלהם. תשובות של משיבים רק אם בחרתם בזה במפורש.' },
  { term: 'מה הוא משנה', detail: 'רק טיוטות, ורק אם נתתם לו הרשאה: יוצר טופס חדש כטיוטה ועורך בטיוטה שדות, הגדרות ולוגיקה. פרסום מחכה לאישור שלכם ב-Formy.' },
  { term: 'מה הוא לא עושה', detail: 'לא עורך טופס שכבר פורסם, לא מפרסם בלי האישור שלכם ב-Formy, ולא שולח מסמכים לחתימה.' },
  { term: 'מסלול ב-Formy', detail: 'כל המסלולים, כולל החינמי. בלי תוספת תשלום.' },
  { term: 'ניתוק', detail: `בכל רגע, ב"${label('mcp.settings_label')}" שבהגדרות החשבון.` },
])

export const SECTION_NAV = Object.freeze([
  { id: 'what', label: 'מה העוזר יכול לעשות' },
  { id: 'mcp', label: 'מה זה MCP' },
  { id: 'howto', label: 'איך מחברים' },
  { id: 'assistants', label: 'השלבים בכל עוזר' },
  { id: 'access', label: 'הרשאות וניתוק' },
  { id: 'limits', label: 'מגבלות ומסלולים' },
  { id: 'examples', label: 'דוגמאות' },
  { id: 'data', label: 'מה קורה למידע' },
  { id: 'faq', label: 'שאלות נפוצות' },
])

/**
 * The consent screen's choices (client/lib/mcp/simple-consent.js): the two
 * read-only levels, and the advanced settings for anything finer, including
 * the draft and publishing permissions neither level grants.
 */
export const CONSENT_CHOICES = Object.freeze({
  structure: label('mcp.simple.level_structure'),
  responses: label('mcp.simple.level_responses'),
  advanced: label('mcp.simple.advanced'),
})

/**
 * What an assistant can ask Formy for, with the consent-screen choice that
 * allows each request and the grants it needs. `operations` maps each MCP
 * operation id (api/resources/mcp/operations/*.php) to the production tool
 * that serves it. The draft rows also name forms.metadata.read, which the
 * tools need on top of their contract grants (FormCreatePlan::GRANTS,
 * DraftAuthoringTool::discoverable).
 */
export const CAPABILITY_ROWS = Object.freeze([
  {
    ask: 'אילו טפסים יש לי ב-Formy?',
    gets: 'שמות סביבות העבודה שבחרתם והתפקיד שלכם בכל אחת, ורשימת הטפסים שבהן.',
    choice: 'structure',
    grants: [label('mcp.grants.workspaces_read'), label('mcp.grants.forms_metadata_read')],
    operations: { 'workspaces.read': 'formy_list_workspaces', 'forms.list': 'formy_list_forms' },
  },
  {
    ask: 'אילו שאלות יש בטופס ההרשמה שלי, ואילו מהן חובה?',
    gets: 'מבנה הטופס בלי התשובות: לכל שדה שבחרתם את השם, הסוג, המזהה והאם הוא חובה או מוסתר, ועוד כמה הגדרות של הטופס.',
    choice: 'structure',
    grants: [label('mcp.grants.forms_metadata_read')],
    operations: { 'forms.read': 'formy_get_form', 'forms.fields.inspect': 'formy_get_form_fields' },
  },
  {
    ask: 'סכם את התגובות מהשבוע האחרון ותגיד מה בולט בהן.',
    gets: `תגובות שנשלחו, עם הערכים של השדות שבחרתם בלבד: עד ${MCP_LIMITS.responsesPerRequest} תגובות בכל בקשה, עם סינון ומיון. את הסיכום כותב העוזר עצמו.`,
    choice: 'responses',
    grants: [label('mcp.grants.submissions_read'), label('mcp.grants.data_sensitive_read')],
    operations: { 'submissions.query': 'formy_query_submissions', 'submissions.detail': 'formy_get_submission' },
  },
  {
    ask: 'אילו חיבורים פעילים בטופס הזה?',
    gets: 'סוגי האינטגרציות בטופס והאם כל אחת פעילה, בלי ההגדרות, הכתובות ופרטי ההתחברות שלהן. רק למי שמורשה לנהל אינטגרציות בסביבת העבודה.',
    choice: 'advanced',
    grants: [label('mcp.grants.integrations_read')],
    operations: { 'integrations.read': 'formy_list_integrations' },
  },
  {
    ask: 'צור טיוטה חדשה של טופס בשם הרשמה לסדנה.',
    gets: `טופס חדש וריק עם השם שביקשתם, שנשמר כטיוטה ולא מתפרסם. את השדות העוזר מוסיף אחר כך, כעריכה של הטיוטה. ההרשאות צריכות לחול על "${label('mcp.all_forms')}", והעוזר יוצר טופס רק בסביבת עבודה שבה גם אתם יכולים ליצור טפסים.`,
    choice: 'advanced',
    grants: [label('mcp.grants.forms_drafts_write'), label('mcp.grants.forms_metadata_read'), label('mcp.grants.operations_read')],
    operations: { 'forms.create': 'formy_create_draft' },
  },
  {
    ask: 'הוסף לטיוטה שדה טלפון חובה ושדה תאריך, ושנה את הכיתוב בכפתור השליחה.',
    gets: 'שינויים בטיוטה בלבד: הוספה, עדכון, הסרה והזזה של שדות טקסט, מספר, תאריך, אימייל, טלפון, קישור, תיבת סימון ובחירה מרשימה, הגדרות כמו עיצוב, כפתור השליחה ועמוד התודה, נוסחאות בשדות מחושבים קיימים, ולוגיקה של הצגה, הסתרה ודילוג לעמוד. רוב השינויים נשמרים מיד; דילוג לעמוד, קביעת ערך או הכיתוב בכפתור של עמוד התודה מחכים לאישור שלכם ב-Formy.',
    choice: 'advanced',
    grants: [label('mcp.grants.forms_drafts_write'), label('mcp.grants.forms_metadata_read'), label('mcp.grants.operations_read')],
    operations: {
      'forms.fields.draft': 'formy_apply_form_changes',
      'forms.settings.draft': 'formy_apply_form_changes',
      'forms.calculations.draft': 'formy_apply_form_changes',
      'forms.logic.draft': 'formy_apply_form_changes',
    },
  },
  {
    ask: 'פרסם את טופס ההרשמה.',
    gets: `בקשת פרסום שמחכה לאישור שלכם. Formy נותנת לעוזר קישור לדף אישור, ושם רואים מה ישתנה: הטופס יהיה ציבורי והקישורים אליו יעבדו, תגובות חדשות יפעילו את החיבורים וההתראות שלו, והוא ייספר במכסת הטפסים הפעילים של המסלול. פרסום מחייב כתובת אימייל מאומתת בחשבון, ומאשרים עם הסיסמה תוך ${MCP_LIMITS.approvalMinutes} דקות. כך גם מחזירים טופס לטיוטה.`,
    choice: 'advanced',
    grants: [label('mcp.grants.forms_publish'), label('mcp.grants.operations_read')],
    operations: { 'forms.visibility': 'formy_change_form_visibility' },
  },
])

export const MCP_DEFINITION = Object.freeze([
  'MCP ‏(Model Context Protocol) הוא תקן פתוח לחיבור עוזרי AI לכלים ולמידע חיצוניים. שירות שתומך בו, כמו Formy, מציג לעוזר רשימה של פעולות, והעוזר מפעיל אותן כשאתם מבקשים ממנו משהו בשיחה. את התקן פרסמה Anthropic, החברה שמפתחת את Claude, והוא נתמך היום גם ב-ChatGPT, ב-Cursor וב-VS Code.',
  'בשביל Formy זה אומר שלא צריך להעתיק תשובות מטופס לתוך הצ׳אט: העוזר קורא אותן ישירות מהחשבון שלכם, רק בגבולות שאישרתם, ואתם יכולים לנתק אותו בכל רגע. אם נתתם לו הרשאה, הוא גם יוצר טיוטות של טפסים ועורך אותן בעצמו.',
])

/** The common path, mirrored by the page's HowTo structured data. */
export const SETUP_STEPS = Object.freeze([
  {
    name: 'פותחים את דף חיבורי ה-AI ב-Formy',
    parts: ['ב-Formy פותחים את הגדרות החשבון, עוברים ללשונית ', formy('mcp.settings_label'), ' ולוחצים ', formy('mcp.manage_connections'), ', או נכנסים ישירות ל-', code('formy.co.il/settings/mcp'), '. הדף מציג את השלבים לכל עוזר ומתעדכן לבד כשהחיבור מאושר.'],
  },
  {
    name: 'מוסיפים את שרת ה-MCP של Formy בעוזר',
    parts: ['בעוזר מוסיפים שרת MCP בכתובת ', code(MCP_SERVER_URL), '. השלבים המדויקים לכל עוזר מופיעים בהמשך העמוד.'],
  },
  {
    name: 'מתחברים ל-Formy ובודקים את החשבון',
    parts: ['העוזר פותח חלון של Formy בשם ', formy('mcp.consent_title'), '. מתחברים, מוודאים שזה החשבון הנכון ולוחצים ', formy('mcp.review_request'), '.'],
  },
  {
    name: 'בוחרים מה העוזר יראה',
    parts: ['משאירים ', formy('mcp.simple.level_structure'), ' (השאלות והשדות, בלי תשובות) או בוחרים ', formy('mcp.simple.level_responses'), '. ב', formy('mcp.simple.some_forms'), ' מסמנים את הטפסים, או בוחרים את כל הטפסים בסביבת העבודה. שום טופס לא מסומן מראש, וב', formy('mcp.simple.advanced'), ' אפשר לבחור כל הרשאה בנפרד ולהגביל טופס לשדות מסוימים. שם, תחת ', formy('mcp.categories.domain'), ', מסמנים את ', formy('mcp.grants.forms_drafts_write'), ' ואת ', formy('mcp.grants.operations_read'), ' אם רוצים שהעוזר ייצור ויערוך טיוטות, ואת ', formy('mcp.grants.forms_publish'), ' אם רוצים שיוכל לבקש לפרסם.'],
  },
  {
    name: 'מאשרים וחוזרים לעוזר',
    parts: ['בודקים את המשפט שמסכם מה העוזר יוכל לקרוא ולוחצים ', formy('mcp.approve_connection'), '. Formy מחזירה אתכם לעוזר, ושם אפשר לשאול.'],
  },
])

export const SETUP_NOTES = Object.freeze([
  `יש ${MCP_LIMITS.consentRequestMinutes} דקות להשלים את האישור. אם הבקשה פגה, או שהתחברתם בינתיים לחשבון אחר, מתחילים את החיבור מחדש מתוך העוזר.`,
  'Formy לא רשומה בספריות האפליקציות של ChatGPT או של Claude, ולכן מוסיפים אותה לפי הכתובת. ChatGPT מציג אזהרה לפני שמוסיפים שרת MCP מותאם; זה צפוי.',
])

/**
 * Steps inside each assistant. `vendor` is the id in client/lib/mcp/vendors.js
 * (MCP_VENDORS); `profiles` are the reviewed OAuth client profiles in
 * infra/terraform/mcp-client-profiles.json that let it sign in.
 */
export const ASSISTANT_GUIDES = Object.freeze([
  {
    vendor: 'claude',
    name: 'Claude',
    where: 'באתר claude.ai ובאפליקציית המחשב. החיבור נשמר בחשבון Claude וזמין גם באפליקציות לנייד.',
    requirement: 'כל מסלולי Claude: ‏Free,‏ Pro,‏ Max,‏ Team ו-Enterprise. במסלול החינמי אפשר להוסיף מחבר מותאם אחד.',
    profiles: ['claude-hosted'],
    steps: [
      ['ב-Claude פותחים את ', ui('Customize'), ' ואז ', ui('Connectors'), '.'],
      ['לוחצים ', ui('+ Add'), ' ובוחרים ', ui('Add custom connector'), '.'],
      ['בשם כותבים ', ui('Formy'), ', מדביקים את הכתובת ', code(MCP_SERVER_URL), ' ולוחצים ', ui('Continue'), '.'],
      ['בהגדרות ההתחברות ש-Claude זיהה לוחצים שוב ', ui('Continue'), ', תחת ', ui('OAuth client'), ' משאירים ', ui("Use Claude's published identity (Recommended)"), ' ולוחצים ', ui('Add'), '.'],
      ['כשנפתח חלון של Formy (או אחרי לחיצה על ', ui('Connect'), ' ליד Formy), מתחברים, בוחרים מה Claude רשאי לקרוא ומאשרים.'],
      ['בשיחה לוחצים ', ui('+'), ', בוחרים ', ui('Connectors'), ' ומפעילים את Formy.'],
    ],
    note: ['בחשבון Team או Enterprise, בעלי הארגון מוסיפים את Formy פעם אחת ב-', ui('Organization settings'), ' ואז ', ui('Connectors'), ', וכל חבר צוות לוחץ ', ui('Connect'), ' ומתחבר לחשבון Formy שלו.'],
    source: 'claude',
  },
  {
    vendor: 'chatgpt',
    name: 'ChatGPT',
    where: 'ב-ChatGPT בדפדפן בלבד. OpenAI לא מאפשרת להוסיף שרת MCP מהאפליקציה לנייד.',
    requirement: 'חשבון Business,‏ Enterprise או Edu. ב-Business רק מנהלים ובעלים יכולים להוסיף שרת MCP; ב-Enterprise ו-Edu גם חברים שקיבלו הרשאה. בחשבון Pro אפשר לחבר שרת לפעולות קריאה ושליפה בלבד: זה מספיק לשאלות על טפסים ותגובות, אבל לא ליצירה, לעריכה או לפרסום. OpenAI לא מונה את Free ו-Plus בין החשבונות שאפשר לחבר בהם שרת MCP.',
    profiles: ['chatgpt'],
    steps: [
      ['ב-ChatGPT בדפדפן פותחים את ', ui('Plugins'), '.'],
      ['לוחצים על ', ui('+'), ' ובוחרים ', ui('Add custom MCP server'), '.'],
      ['בשם כותבים ', ui('Formy'), ', תחת ', ui('Connection'), ' מדביקים את הכתובת ', code(MCP_SERVER_URL), ', ובאימות בוחרים ', ui('OAuth'), '.'],
      ['באזהרה מסמנים ', ui('I understand and want to continue'), ' ולוחצים ', ui('Create as a plugin'), '.'],
      ['כש-ChatGPT פותח חלון של Formy, מתחברים, בוחרים מה הוא רשאי לקרוא ומאשרים.'],
      ['בשיחה חדשה מקלידים ', ui('@'), ' ובוחרים את Formy.'],
    ],
    note: ['ChatGPT מבקש אישור לפני פעולות מסוימות, לפי ההרשאות של ה-plugin וההקשר. זה לא מחליף את האישור ב-Formy: פרסום טופס מחכה תמיד לאישור שלכם בדף של Formy.'],
    source: 'chatgpt',
    screenshot: 'chatgpt',
  },
  {
    vendor: 'cursor',
    name: 'Cursor',
    where: 'באפליקציית Cursor במחשב.',
    requirement: 'למי שכבר עובד עם Cursor. החיבור נעשה מתוך האפליקציה.',
    profiles: ['cursor-desktop'],
    steps: [
      ['בדף חיבורי ה-AI ב-Formy לוחצים ', formy('mcp.connect.add_cursor'), '. Cursor נפתח עם Formy מוכן להתקנה; לוחצים ', ui('Install'), '.'],
      ['ליד Formy לוחצים ', ui('Connect'), '. נפתח חלון של Formy בדפדפן: מתחברים ומאשרים.'],
      ['בצ׳אט של Cursor, במצב ', ui('Agent'), ', מבקשים משהו מ-Formy.'],
    ],
    fallback: {
      intro: ['אם הכפתור לא פתח את Cursor, מוסיפים את זה לקובץ ', code('~/.cursor/mcp.json'), ' ושומרים:'],
      code: '{\n  "mcpServers": {\n    "formy": { "url": "https://formy.co.il/mcp" }\n  }\n}',
    },
    source: 'cursor',
  },
  {
    vendor: 'vscode',
    name: 'VS Code עם GitHub Copilot',
    where: 'ב-VS Code במחשב, עם GitHub Copilot Chat.',
    requirement: 'למי שעובד ב-VS Code עם GitHub Copilot.',
    profiles: ['vscode'],
    steps: [
      ['בדף חיבורי ה-AI ב-Formy לוחצים ', formy('mcp.connect.add_vscode'), '. VS Code נפתח עם Formy; לוחצים ', ui('Install'), '.'],
      ['כש-VS Code מבקש לאשר התחברות לשרת, לוחצים ', ui('Allow'), '. נפתח חלון של Formy בדפדפן: מתחברים ומאשרים.'],
      ['ב-Copilot Chat, במצב ', ui('Agent'), ', מבקשים משהו מ-Formy.'],
    ],
    fallback: {
      intro: ['אפשר גם להריץ בטרמינל:'],
      code: 'code --add-mcp \'{"name":"formy","type":"http","url":"https://formy.co.il/mcp"}\'',
    },
    source: 'vscode',
  },
  {
    vendor: 'claude-code',
    name: 'Claude Code',
    where: 'בטרמינל, למפתחים שעובדים עם Claude Code.',
    requirement: 'Formy מזהה את Claude Code לפי מסמך הזיהוי הציבורי של Anthropic, בלי רישום אוטומטי, ולכן צריך גרסה עדכנית של Claude Code.',
    profiles: ['claude-code'],
    steps: [
      ['בטרמינל מריצים ', code('claude mcp add --transport http formy https://formy.co.il/mcp'), '.'],
      ['בתוך Claude Code מקלידים ', ui('/mcp'), ', בוחרים ', ui('formy'), ' ואז ', ui('Authenticate'), '. אפשר גם להריץ ', code('claude mcp login formy'), ' מהטרמינל.'],
      ['נפתח חלון של Formy בדפדפן: מתחברים ומאשרים.'],
    ],
    source: 'claudeCode',
  },
])

/** Vendor documentation the steps follow, and the day it was last read. */
export const VENDOR_SOURCES = Object.freeze({
  claude: { label: 'Anthropic: Get started with custom connectors using remote MCP', url: 'https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp' },
  chatgpt: { label: 'OpenAI: Connecting custom MCP servers in ChatGPT', url: 'https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt' },
  cursor: { label: 'Cursor: Model Context Protocol', url: 'https://cursor.com/docs/context/mcp' },
  vscode: { label: 'VS Code: Add and manage MCP servers', url: 'https://code.visualstudio.com/docs/copilot/customization/mcp-servers' },
  claudeCode: { label: 'Claude Code: Connect to tools via MCP', url: 'https://code.claude.com/docs/en/mcp' },
})
export const VENDOR_SOURCES_READ_AT = '2026-10-16'
export const VENDOR_SOURCES_READ_LABEL = '16 באוקטובר 2026'

/** Permissions, approvals and control: what the owner decides, in order. */
export const ACCESS_POINTS = Object.freeze([
  {
    title: 'אתם בוחרים את הגבולות',
    text: `בחלון האישור בוחרים אם העוזר יקרא את הטפסים בלבד או גם את התשובות, ואילו טפסים: רק אלה שסימנתם, או כל הטפסים בסביבת העבודה, כולל טפסים שתיצרו בה אחר כך. ב"${label('mcp.simple.advanced')}" בוחרים ביתר פירוט: כמה סביבות עבודה (עד ${MCP_LIMITS.workspacesPerConnection} בחיבור), טפסים מסוימים בכל אחת (עד ${MCP_LIMITS.formsPerWorkspace}) ושדות מסוימים בכל טופס (עד ${MCP_LIMITS.fieldsPerForm}). סביבת עבודה שתיצרו אחר כך לא מתווספת לחיבור מעצמה.`,
  },
  {
    title: 'תשובות של משיבים הן הרשאה נפרדת',
    text: `מבנה טופס אפשר לקרוא בלי לראות אף תשובה, וזו ברירת המחדל: "${label('mcp.simple.level_structure')}". כדי שהעוזר יקרא תשובות בוחרים "${label('mcp.simple.level_responses')}". הבחירה הזו מעניקה את ההרשאות "${label('mcp.grants.submissions_read')}", "${label('mcp.grants.submissions_aggregate')}" ו"${label('mcp.grants.data_sensitive_read')}", והעוזר מקבל את כל השדות של הטפסים שבחרתם, או רק שדות מסוימים אם הגבלתם אותם ב"${label('mcp.simple.advanced')}". ערכים של שדות סיסמה לא נמסרים אף פעם.`,
  },
  {
    title: 'יצירה, עריכה ופרסום הם הרשאות נפרדות',
    text: `שתי הבחירות שבחלון האישור נותנות לעוזר רק לקרוא. כדי שייצור ויערוך טיוטות, פותחים את "${label('mcp.simple.advanced')}" ומסמנים "${label('mcp.grants.forms_drafts_write')}" ו"${label('mcp.grants.operations_read')}", לצד "${label('mcp.grants.forms_metadata_read')}". טופס חדש העוזר יוצר רק בסביבת עבודה שנתתם בה "${label('mcp.all_forms')}", וכדי להוסיף שדות לטופס או לשנות את ההגדרות שלו, העוזר צריך גישה לכל השדות בו: "${label('mcp.all_fields')}", או "${label('mcp.all_forms')}". כדי שיוכל לבקש לפרסם טופס או להחזיר אותו לטיוטה, מסמנים גם "${label('mcp.grants.forms_publish')}". התפקיד שלכם ממשיך לחול: בסביבת עבודה שבה אתם יכולים רק לצפות, העוזר לא ישנה דבר גם אם סימנתם את ההרשאות.`,
  },
  {
    title: 'הסכמה לחיבור אינה אישור לפעולה',
    text: `ההרשאות קובעות מה העוזר רשאי לבקש. פעולה בעלת השלכות, כמו פרסום טופס, החזרה שלו לטיוטה, העברה לאשפה או הכנת קובץ ייצוא, מחכה לאישור נפרד ב-Formy: העוזר מקבל קישור לדף אישור, ושם רואים מה ישתנה ומאשרים עם הסיסמה שלכם וקוד אימות דו-שלבי אם הפעלתם אותו, תוך ${MCP_LIMITS.approvalMinutes} דקות. גם שינויים מסוימים בטיוטה, כמו דילוג לעמוד או קביעת ערך, מחכים לאישור כזה.`,
  },
  {
    title: 'רואים כל חיבור, מצמצמים או מנתקים',
    text: `בדף "${label('mcp.connections_title')}" מופיע כל חיבור: מתי אושר, מתי נעשה בו שימוש אחרון ועד מתי ההסכמה בתוקף. לחיצה על "${label('mcp.view_access')}" מראה בדיוק מה הוא רשאי לקרוא ולשנות. "${label('mcp.reduce_access')}" רק מסירה הרשאות, ואחריה העוזר צריך אישור מחדש. "${label('mcp.disconnect')}" עוצר כל עבודה עתידית דרך החיבור, אבל לא מבטל דברים שכבר נעשו.`,
  },
  {
    title: 'החיבור לא נשאר פתוח לנצח',
    text: `הסכמה בתוקף ${MCP_LIMITS.consentDays} יום. אם לא השתמשתם בחיבור ${MCP_LIMITS.refreshIdleDays} ימים, ובכל מקרה אחרי ${MCP_LIMITS.refreshAbsoluteDays} יום, העוזר יבקש מכם להתחבר ל-Formy ולאשר שוב.`,
  },
])

/** Plan availability: no Formy plan gate (no `mcp` key in api/config/plans.php). */
export const PLAN_ROWS = Object.freeze([
  { plan: 'חינמי', available: 'כן' },
  { plan: 'לייט', available: 'כן' },
  { plan: 'בייסיק', available: 'כן' },
  { plan: 'פרו', available: 'כן' },
  { plan: 'ללא הגבלה', available: 'כן' },
])
export const PLAN_NOTE = 'החיבור עצמו לא עולה כסף ולא נספר במכסות של Formy. התפקיד שלכם בסביבת העבודה ומגבלות המסלול ממשיכים לחול: העוזר לא יכול לקרוא או לשנות יותר ממה שאתם רשאים ב-Formy, וטופס שמתפרסם דרכו נספר במכסת הטפסים הפעילים כמו כל טופס.'

export const LIMIT_ROWS = Object.freeze([
  { limit: 'חיבורים פעילים למשתמש', value: `עד ${MCP_LIMITS.connectionsPerUser}` },
  { limit: 'סביבות עבודה בחיבור אחד', value: `עד ${MCP_LIMITS.workspacesPerConnection}` },
  { limit: 'טפסים מסוימים בכל סביבת עבודה', value: `עד ${MCP_LIMITS.formsPerWorkspace}, או כל סביבת העבודה` },
  { limit: 'שדות מסוימים בכל טופס', value: `עד ${MCP_LIMITS.fieldsPerForm}, או כל השדות` },
  { limit: 'תגובות בכל בקשה של העוזר', value: `עד ${MCP_LIMITS.responsesPerRequest}, והעוזר יכול לבקש את הדף הבא` },
  { limit: 'קצב בקשות', value: `עד ${MCP_LIMITS.requestsPerUserPerMinute} בדקה למשתמש, ועד ${MCP_LIMITS.requestsPerConnectionPerMinute} בדקה לחיבור` },
  { limit: 'תוקף ההסכמה', value: `${MCP_LIMITS.consentDays} יום; התחברות מחדש אחרי ${MCP_LIMITS.refreshIdleDays} ימים בלי שימוש, ובכל מקרה אחרי ${MCP_LIMITS.refreshAbsoluteDays} יום` },
])

/** What it can't do, stated as plainly as what it does. */
export const NOT_SUPPORTED = Object.freeze([
  'לערוך טופס שכבר פורסם. העוזר יוצר ועורך רק טיוטות. טופס מפורסם משנים בעוזר ה-AI שבעורך של Formy.',
  'לערוך כל טיוטה. העוזר מוסיף רק שדות טקסט, מספר, תאריך, אימייל, טלפון, קישור, תיבת סימון ובחירה מרשימה, ולא נוגע בטיוטה שיש בה חיבורים או התראות במייל, סבב חתימות, תרגומים או שדות מסוגים אחרים, כמו העלאת קבצים או חתימה. טיוטה כזו ממשיכים בעורך של Formy.',
  'לפרסם טופס בלי האישור שלכם. בקשת פרסום מחכה לאישור בדף של Formy, וכך גם החזרה לטיוטה.',
  'לשלוח טופס לחתימה, לשלוח תזכורת או לשלוח הודעה בשמכם.',
  'לפתוח קבצים שהועלו או חתימות. העוזר רואה רק שהשדה מולא ובאיזה סוג, ולא מקבל כתובות IP או את תיעוד החתימה.',
  `למסור לכם קובץ ייצוא בצ׳אט. עוזר יכול להגיש בקשת ייצוא של עד ${MCP_LIMITS.exportRows} תגובות, והיא מחכה לאישור שלכם ב-Formy, אבל הקובץ נשמר שעה אחת בלבד ונגיש רק דרך החיבור שביקש אותו. קובץ Excel או CSV בשבילכם מייצאים מטבלת התגובות ב-Formy.`,
  'לאשר פרסום או ייצוא מחשבון שאין לו סיסמה ב-Formy, למשל חשבון שנפתח דרך Google: אישור פעולה דורש את הסיסמה.',
  'להתחבר מעוזרים אחרים, כמו Gemini, ‏Microsoft Copilot, ‏Perplexity או Windsurf. Formy מקבלת רק את העוזרים שבעמוד הזה, וכל עוזר אחר נדחה בשלב ההתחברות.',
  'להתחבר עם אסימון גישה ל-API של Formy. שרת ה-MCP מקבל רק התחברות OAuth מהעוזר, ואסימוני API נשארים לשימוש ב-API.',
])

/** Worked examples: real jobs and the narrowest grant that serves each. */
export const EXAMPLES = Object.freeze([
  {
    title: 'רכזת הרשמה לחוגים',
    ask: 'כמה ילדים נרשמו השבוע לכל קבוצה, ולמי עדיין לא סומן אישור הורים?',
    grant: `טופס ההרשמה בלבד, עם השדות "שם הילד", "קבוצה" ו"אישור הורים", והרשאות "${label('mcp.grants.submissions_read')}" ו"${label('mcp.grants.data_sensitive_read')}".`,
  },
  {
    title: 'מנהל משרד עם טופס פניות',
    ask: 'מה שלושת הנושאים שחוזרים הכי הרבה בפניות מהחודש האחרון?',
    grant: 'טופס הפניות בלבד, עם השדות "נושא" ו"תיאור הפנייה". אין צורך לתת לעוזר את הטלפון או את המייל של הפונים.',
  },
  {
    title: 'מפתחת שמטמיעה טופס באתר',
    ask: 'תן לי את המזהים של השדות "שם מלא" ו"טלפון" בטופס יצירת הקשר.',
    grant: `"${label('mcp.grants.forms_metadata_read')}" בלבד: העוזר מקבל את מבנה הטופס ואת מזהי השדות, בלי אף תשובה. ב-Cursor או ב-VS Code אפשר להמשיך משם לקוד.`,
  },
])
export const EXAMPLES_NOTE = `הבקשות כאן הן דוגמאות לשימוש. הגבלה לשדות מסוימים או להרשאה אחת נעשית ב"${label('mcp.simple.advanced')}" שבחלון האישור. מה שהעוזר עונה תלוי במודל ובמה שבחרתם שם.`

export const DATA_POINTS = Object.freeze([
  'מה שהעוזר קורא עובר לספק שלו. כש-Claude או ChatGPT קוראים תשובות מטופס, התוכן מעובד אצל Anthropic או OpenAI לפי החשבון וההסכם שלכם איתם, כמו כל טקסט שמדביקים בצ׳אט. Formy לא שולטת במה שקורה לו שם.',
  'לכן כדאי להתחיל מטופס אחד ומהשדות שהעוזר באמת צריך. אם הטפסים אוספים מידע אישי על לקוחות, מטופלים או עובדים, ההחלטה להעביר אותו לעוזר AI חיצוני היא שלכם כבעלי המידע.',
  'השרת של Formy מורה לעוזר להתייחס לטקסט שבטפסים ובתשובות כמידע ולא כהוראות. זו הנחיה לעוזר, לא הגנה מלאה מפני תשובה שמנסה להטעות אותו, ולכן גם מהסיבה הזו כדאי לצמצם את מה שהוא קורא.',
])

export const COMPARISON_NOTE = 'MCP משלים את האוטומציות: חיבור עוזר עובד כששואלים אותו, בזמן שאינטגרציית Webhook או Make מגיבה לכל תגובה חדשה בעצמה. כדי שכל תגובה חדשה תעבור אוטומטית למודל שפה לסיכום או לסיווג, בונים תרחיש ב-Make.'

export const FAQ_ITEMS = Object.freeze([
  {
    question: 'מה זה MCP?',
    answer: 'MCP ‏(Model Context Protocol) הוא תקן פתוח לחיבור עוזרי AI לכלים ולמידע חיצוניים. Formy מפעילה שרת MCP בכתובת https://formy.co.il/mcp, ו-Claude,‏ ChatGPT,‏ Cursor,‏ VS Code ו-Claude Code יכולים להתחבר אליו ולעבוד בגבולות שאישרתם להם.',
  },
  {
    question: 'אפשר לחבר את ChatGPT ל-Formy?',
    answer: 'כן, ב-ChatGPT בדפדפן בחשבון Business,‏ Enterprise או Edu: ב-Plugins לוחצים +, בוחרים Add custom MCP server, מדביקים את הכתובת https://formy.co.il/mcp, בוחרים OAuth ומאשרים את הגישה בחלון של Formy. בחשבון Pro אפשר לחבר לקריאה בלבד, וזה מספיק לשאלות על טפסים ותגובות, אבל לא ליצירה ולעריכה של טיוטות.',
  },
  {
    question: 'איך מחברים את Claude ל-Formy?',
    answer: 'ב-Claude פותחים Customize ואז Connectors, לוחצים + Add ובוחרים Add custom connector, מדביקים את הכתובת https://formy.co.il/mcp, ממשיכים ומאשרים את הגישה בחלון של Formy. זה עובד בכל מסלולי Claude; במסלול החינמי אפשר להוסיף מחבר מותאם אחד.',
  },
  {
    question: 'מה העוזר יכול לראות, והאם הוא יכול לשנות משהו?',
    answer: 'הוא רואה רק את הטפסים שבחרתם בחלון האישור, וכברירת מחדל רק את המבנה שלהם: השאלות והשדות. תשובות של משיבים הוא קורא רק אם בחרתם "את הטפסים ואת התגובות". לשנות משהו הוא יכול רק אם נתתם לו את ההרשאות לכך ב"הגדרות מתקדמות": ליצור טיוטות של טפסים ולערוך אותן, ולבקש לפרסם טופס. פרסום מחכה לאישור שלכם ב-Formy, וטופס שכבר פורסם הוא לא עורך.',
  },
  {
    question: 'אפשר לתת לעוזר גישה רק לטופס אחד?',
    answer: 'כן. בחלון האישור משאירים את "רק הטפסים שאסמן" ומסמנים טופס אחד. ב"הגדרות מתקדמות" אפשר להגביל אותו גם לשדות מסוימים. העוזר לא יראה טפסים או שדות אחרים.',
  },
  {
    question: 'כמה זה עולה?',
    answer: 'ב-Formy החיבור זמין בכל המסלולים, כולל החינמי, בלי תוספת תשלום. מה שכן תלוי במסלול הוא העוזר: ב-ChatGPT צריך Business,‏ Enterprise או Edu (או Pro לקריאה בלבד), וב-Claude כל מסלול עובד.',
  },
  {
    question: 'צריך מפתח API?',
    answer: 'לא. העוזר פותח חלון של Formy, מתחברים לחשבון ומאשרים. אסימוני הגישה ל-API של Formy לא עובדים בשרת ה-MCP.',
  },
  {
    question: 'איך מנתקים עוזר?',
    answer: 'בהגדרות החשבון ב-Formy פותחים "חיבורי AI ‏(MCP)", לוחצים "ניהול חיבורים", ולצד החיבור לוחצים "ניתוק" ומאשרים. מאותו רגע העוזר לא יכול להשתמש בחיבור. אפשר גם רק לצמצם את הגישה.',
  },
  {
    question: 'אפשר ליצור טופס מתוך ChatGPT או Claude?',
    answer: 'כן, כטיוטה. אם נתתם לעוזר הרשאה ליצור ולערוך טיוטות ב"הגדרות מתקדמות", הוא יוצר טופס ריק שלא פורסם ומוסיף לו שדות, ואחר כך יכול לבקש לפרסם אותו, באישור שלכם ב-Formy. כדי לבנות טופס שלם מתיאור בעברית, או לשנות טופס שכבר פורסם, משתמשים בבנאי ה-AI ובעוזר שבעורך של Formy, שזמינים בכל המסלולים במסגרת מכסת ה-AI החודשית.',
  },
  {
    question: 'זה עובד בעברית?',
    answer: 'כן. שואלים בעברית, ו-Formy מחזירה לעוזר את שמות השדות והתשובות כפי שהם כתובים בטופס. איכות התשובה עצמה תלויה במודל של העוזר.',
  },
  {
    question: 'אפשר לחבר את Gemini או את Microsoft Copilot?',
    answer: 'לא. Formy מקבלת רק את Claude,‏ ChatGPT,‏ Cursor,‏ VS Code עם GitHub Copilot ו-Claude Code. עוזר אחר נדחה בשלב ההתחברות.',
  },
  {
    question: 'מה ההבדל בין זה לבין חיבור דרך Make או Webhook?',
    answer: 'חיבור עוזר עובד כשאתם שואלים אותו. Make ו-Webhook מגיבים לכל תגובה חדשה בעצמם, למשל כדי להעביר אותה אוטומטית למודל שפה לסיכום. אפשר להשתמש בשניהם יחד.',
  },
  {
    question: 'התשובות מהטפסים עוברות ל-OpenAI או ל-Anthropic?',
    answer: 'כן, מה שהעוזר קורא עובר לספק שלו ומעובד לפי החשבון וההסכם שלכם איתו. לכן כדאי לתת לעוזר רק את הטפסים והשדות שהוא צריך.',
  },
])

/** Neighbouring owners and next steps (plain paths: no ?ref= between marketing pages). */
export const RELATED_LINKS = Object.freeze([
  { to: '/features/ai-form-builder', label: 'בנאי טפסים מבוסס AI', text: 'יצירת טופס מתיאור בעברית, בתוך Formy.' },
  { to: '/features/ai-form-assistant', label: 'עוזר ה-AI בעורך', text: 'שינוי טופס קיים בצ׳אט, בתוך Formy, עם אישור לפני פרסום, חתימות וחיבורים.' },
  { to: '/integrations/how-to-connect-your-form-with-make', label: 'חיבור טופס ל-Make', text: 'להעביר כל תגובה חדשה אוטומטית למודל שפה או למערכת אחרת.' },
  { to: '/features/webhooks', label: 'Webhooks לטפסים', text: 'שליחת כל תגובה חדשה לשרת שלכם, חתומה.' },
  { to: '/features/privacy-compliance', label: 'פרטיות בטפסים', text: 'מה Formy עושה כדי לצמצם ולהגן על מידע אישי.' },
  { to: '/features', label: 'כל היכולות של Formy', text: 'רשימת היכולות המלאה, לפי מסלול.' },
])
