/**
 * @fileoverview /features/ai-form-assistant: the assistant in the form editor
 * that changes a form that already exists, by chat. It edits questions,
 * settings and the form's emails straight away; it prepares a client's
 * personal link, a signing round, a connection to a pasted address, and
 * publishing, closing or a password as cards the owner confirms; it reads
 * attached documents; it answers questions about the rest of Formy.
 *
 * Capability manifest ids `ai-chat-upload-document`, `ai-block-lock`,
 * `ai-tag-fields`, `ai-approval`, `ai-rename-form`, `ai-prefill-link`,
 * `ai-signing-round`, `ai-connect-integration`, `ai-form-lifecycle`,
 * `ai-contact-support`, `plan-and-usage` and the rest listed in
 * AI_FORM_ASSISTANT_CAPABILITIES (client/data/capabilities.js and
 * capability-knowledge/); /features directory rows `ai-form-generation`,
 * `version-history`, `remember-on-device`, `input-masks` and `make`
 * (data/seo/capability-directory.js); `payment-field`
 * (data/seo/page-provenance.js CODE_CAPABILITIES), because the page says the
 * assistant sets up no payments.
 *
 * Plan gates (api/config/plans.php and the live plan matrix, production
 * version 22b720cfb, read on 2026-10-17): `ai_generation` is on every plan,
 * metered by `ai_generations_per_month` (Free 10, Lite 100, Basic 400, Pro
 * 1,500, Unlimited no cap) per account; `ai_prompt_chars` is 20,000 on every
 * plan; `ai_attachments_per_request` is 3 / 5 / 8 / 10 / 10. Slack and
 * Discord from the chat need `pro_integrations` (Basic and above), a
 * confirmation email to the respondent needs `email_advanced_recipients`
 * (Lite and above), and a signing round is capped by `max_signing_steps`
 * (3 / 5 / 10 / none / none, never more than 20).
 *
 * Every number, plan, limit and interface label the page states lives in this
 * file, and test/unit/ai-form-assistant-page.test.ts pins each one to the code
 * that makes it true: the limits to the constants and validation rules that
 * enforce them, the plans to plans.php and the plan matrix, every quoted label
 * to client/i18n/lang/he.json, every example to the manifest, the docs or the
 * template whose fields it names, and the rendered page to its structured data.
 *
 * Brief and claims ledger: docs/seo/briefs/features/ai-form-assistant.md.
 * Author: Tomer Gal (CTO). Approval: approved by Tomer Gal (CTO) — standing
 * approval, 2026-10-16.
 */

import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix.js'

export const AI_FORM_ASSISTANT_PATH = '/features/ai-form-assistant'

/**
 * The capabilities whose state the page's claims depend on (page provenance),
 * including the one it says the assistant never sets up (in-form payments).
 */
export const AI_FORM_ASSISTANT_CAPABILITIES = Object.freeze([
  'ai-form-generation',
  'ai-chat-upload-document',
  'ai-block-lock',
  'ai-tag-fields',
  'ai-approval',
  'ai-rename-form',
  'ai-prefill-link',
  'ai-signing-round',
  'ai-connect-integration',
  'ai-form-lifecycle',
  'ai-contact-support',
  'plan-and-usage',
  'connect-ai-assistants',
  'url-prefill',
  'read-only-prefill',
  'signing-flow',
  'signed-documents-meter',
  'publish-form',
  'close-form',
  'form-password',
  'email-notifications',
  'webhook',
  'make',
  'automation-platforms',
  'slack-discord-telegram',
  'google-sheets',
  'google-drive',
  'morning-invoices',
  'remember-on-device',
  'input-masks',
  'conditional-logic',
  'repeatable-group',
  'version-history',
  'templates',
  'payment-field',
])

/** First published, and the day every fact below was last checked against production. */
export const AI_FORM_ASSISTANT_PUBLISHED_AT = '2026-10-17'
export const AI_FORM_ASSISTANT_VERIFIED_AT = '2026-11-15'
export const AI_FORM_ASSISTANT_VERIFIED_LABEL = '15 בנובמבר 2026'

/** The deployed version the facts were read from (`/api/content/feature-flags` `version`). */
export const PRODUCTION_VERSION_CHECKED = 'e4d7894e0'

/** Plan features the page names, as api/config/plans.php keys them. */
export const PLAN_FEATURES = Object.freeze({
  ai: 'ai_generation',
  chatChannels: 'pro_integrations',
  respondentEmail: 'email_advanced_recipients',
  versionHistory: 'analytics',
  removeBranding: 'remove_branding',
  redirect: 'redirect_url',
  linkPreview: 'seo_meta',
  ipTracking: 'ip_tracking',
  partialSubmissions: 'partial_submissions',
  editableSubmissions: 'editable_submissions',
  repeatableGroups: 'repeatable_groups',
  numbering: 'generated_ids',
  batchFill: 'bulk_send',
})

/** The limits the page states, each pinned by the test to the code that enforces it. */
export const LIMITS = Object.freeze({
  promptChars: 20_000, // AiRequestLimits::MAX_PROMPT_CHARS; plans.php ai_prompt_chars on every tier
  historyMessages: 10, // AiChatFormRequest::MAX_HISTORY_TURNS; the modal's MAX_HISTORY_TURNS
  messagesPerMinute: 10, // routes/api.php: ai/chat throttle:10,1
  formBlocks: 300, // AiRequestLimits::MAX_FORM_BLOCKS
  fileMb: 15, // AiAttachmentTypes::MAX_KILOBYTES_PER_FILE (15360 KB)
  totalMb: 40, // AiAttachmentTypes::MAX_TOTAL_KILOBYTES (40960 KB)
  pagesPerRequest: 40, // config/services.php document_reading.max_pages (AI_DOCUMENT_MAX_PAGES unset in production)
  linksPerMessage: 5, // FormChatOperationSchemas::MAX_PREFILL_LINKS
  connectionsPerMessage: 3, // FormChatConnections::MAX_PER_TURN
  signingParticipantsMax: 20, // FormChatSigningRound::MAX_PARTICIPANTS
  passwordMaxChars: 100, // FormChatLifecycle::MAX_PASSWORD
  closedTextMaxChars: 1000, // FormChatLifecycle::MAX_CLOSED_TEXT
  dateOnlyClosesAt: '23:59', // FormChatLifecycle::parseLocal
  titleMaxChars: 255, // FormChatEditor::MAX_TITLE_LENGTH
  emptyTurnRefunds: 6, // RefundsFailedAiGeneration::MAX_EMPTY_TURN_REFUNDS_PER_PERIOD
  knowledgeEntriesInFull: 3, // ProductKnowledge::MAX_SELECTED
  transcriptMessages: 40, // ai-chat-transcript.js MAX_PERSISTED_MESSAGES
  attachmentRetentionDays: 30, // AI_ATTACHMENT_RETENTION_DAYS in infra/terraform/service_common.tf
  unsentUploadHours: 24, // CleanAiAttachments::RETENTION_HOURS
})

/**
 * Files one message may carry, per plan (`ai_attachments_per_request` in
 * api/config/plans.php, mirrored by the plan matrix).
 */
export const ATTACHMENTS_PER_MESSAGE = Object.freeze(Object.fromEntries(
  FALLBACK_PLAN_MATRIX.tier_order.map((tier) => [tier, FALLBACK_PLAN_MATRIX.tiers[tier].limits.ai_attachments_per_request]),
))

/**
 * Interface labels the page quotes, keyed by their i18n path. The page writes
 * them through this map so a label is spelled one way, and the test compares
 * each with he.json.
 */
export const UI_LABELS = Object.freeze({
  'editor.ai_chat.button': 'עוזר AI',
  'editor.ai_chat.title': 'שיחה עם הטופס',
  'editor.ai_chat.prompt_label': 'מה לשנות בטופס?',
  'editor.ai_chat.shortcut_hint': 'Enter לשליחה · Shift+Enter לשורה חדשה',
  'editor.ai_chat.mention_button': 'תיוג בלוק מהטופס',
  'editor.ai_chat.document.attach': 'צירוף קבצים',
  'editor.ai_chat.rollback': 'ביטול השינוי',
  'editor.ai_chat.support_hint': 'לא הסתדר? כתבו לתמיכה',
  'editor.ai_chat.rate_limited': 'שלחתם הודעות רבות ברצף. המתינו רגע ונסו שוב.',
  'editor.ai_chat.locked_body': 'עריכה בשיחה כלולה בכל המסלולים, כולל החינמי. אם ההודעה הזו מוצגת, יכולות ה-AI כבויות בחשבון — בדקו את פרטי המסלול או פנו למנהל סביבת העבודה.',
  'editor.ai_chat.outcomes.changed': 'השינויים הוחלו בעורך',
  'editor.ai_chat.outcomes.partial': 'רק חלק מהבקשה הוחל בעורך',
  'editor.ai_chat.outcomes.pending_confirmation': 'התוצאה מוכנה — ממתינים לאישור לפני החלה',
  'editor.ai_chat.outcomes.answer': 'תשובה בלבד — ללא שינוי בטופס',
  'editor.ai_chat.outcomes.plan': 'תכנון בלבד — ללא שינוי בטופס',
  'editor.ai_chat.confirm.delete_title': 'הפעולה הזו תמחק בלוקים — צריך את האישור שלך',
  'editor.ai_chat.confirm.accept': 'כן, מחקו והמשיכו',
  'editor.ai_chat.confirm.decline': 'לא, השאירו כמו שזה',
  'editor.ai_chat.requests.lifecycle_title': 'שינוי במצב הטופס — צריך את האישור שלך',
  'editor.ai_chat.requests.confirm_lifecycle': 'כן, החילו',
  'editor.ai_chat.requests.confirm_publish': 'כן, פרסמו',
  'editor.ai_chat.requests.confirm_connection': 'כן, חברו',
  'editor.ai_chat.signing_round.title': 'סבב חתימות מוצע — צריך את האישור שלך',
  'editor.ai_chat.signing_round.confirm': 'כן, שמרו את הסבב',
  'editor.ai_chat.requests.auto_number.title': 'מספר רץ אוטומטי — צריך את האישור שלך',
  'editor.ai_chat.requests.auto_number.confirm': 'כן, החילו',
  'editor.ai_chat.batch_fill.add': 'הוספה לרשימה',
  'editor.ai_chat.batch_fill.replace': 'החלפת הרשימה',
  'editor.ai_chat.prefill_links.send_yourself': 'הקישור לא נשלח לאף אחד. העתיקו אותו ושלחו בעצמכם.',
  'editor.ai_chat.prefill_links.copy': 'העתקת הקישור',
  'editor.ai_chat.prefill_links.locked': 'נעול',
  'editor.ai_chat.setting_groups.set_branding': 'עיצוב ומיתוג',
  'editor.ai_chat.setting_groups.set_experience': 'חוויית המילוי',
  'editor.ai_chat.setting_groups.set_success_page': 'מסך הסיום',
  'editor.ai_chat.setting_groups.set_privacy': 'פרטיות ונתונים',
  'editor.ai_chat.setting_groups.set_seo': 'תצוגה בשיתוף ובחיפוש',
  'editor.ai_chat.setting_groups.set_documents': 'מסמך PDF',
  'editor.field_panel.ai_lock_title': 'הגנה מפני AI',
  'editor.field_panel.ai_lock_label': 'נעילה מפני שינויי AI',
  'editor.field_panel.ai_lock_toggle_help': 'העוזר עדיין יוכל להוסיף בלוקים סביבו, אך לא לשנות, להזיז או למחוק אותו. מתאים לתנאי שירות, מדיניות פרטיות והצהרת חתימה.',
  'editor.field_state.disabled': 'מושבת',
  'editor.save.publish_form': 'פרסום טופס',
  'editor.settings_modal.submission': 'שליחה ותגובות',
  'editor.signing.title': 'סבב חתימות',
  'editor.presentation.classic_label': 'קלאסי',
  'editor.presentation.focused_label': 'ממוקד',
  'forms.show.nav.integrations': 'אינטגרציות',
  'ai_quota.exhausted_title': 'נגמרו הודעות ה-AI לחודש הזה',
})

/**
 * Lines the receipt and the cards build from a label and one value. Each is
 * the label from he.json with its placeholder filled, and the test rebuilds
 * it the same way.
 */
export const BUILT_LABELS = Object.freeze({
  refusedLocked: { key: 'editor.ai_chat.changes.refused', values: { name: '' }, text: 'לא שונה — נעול:' },
  connectionTitle: { key: 'editor.ai_chat.requests.connection_title', values: { service: 'Make' }, text: 'חיבור ל-Make — צריך את האישור שלך' },
})

/**
 * What owners write, as the product records it: the manifest's own phrasings
 * (`asks`), the editor's placeholder, and the reference doc's examples
 * (docs/features/ai-form-editor.mdx). The test finds each one at its source.
 */
export const EXAMPLE_PROMPTS = Object.freeze({
  addField: { text: 'הוסיפו שדה טלפון חובה אחרי השם, ושדה עיר עם רשימת בחירה', source: { i18n: 'editor.ai_chat.ideas.add_field.prompt' } },
  tagged: { text: 'הפכו את @דוא"ל לשדה חובה', source: { doc: 'docs/features/ai-form-editor.mdx' } },
  behaviour: { text: 'החליפו את @חודש הדיווח ברשימה נפתחת של כל 12 חודשי השנה. אין צורך לבחור יום.', source: { doc: 'docs/features/ai-form-editor.mdx' } },
  describeFirst: { text: 'לפני ביצוע השינוי כתוב לי מה אתה עומד לשנות', source: { manifest: 'ai-approval' } },
  personalLink: { text: 'תכין לי קישור לדנה כהן עם חבילה 2 ומחיר 13,000, ושהיא לא תוכל לשנות אותם', source: { doc: 'docs/features/ai-form-editor.mdx' } },
  signingRound: { text: 'אחרי שהלקוח חותם גם אני רוצה לחתום, ותוסיף שהמשרד יקבל עותק: office@example.com', source: { doc: 'docs/features/ai-form-editor.mdx' } },
  connect: { text: 'תחבר את הטופס ל-Make, זו הכתובת', source: { manifest: 'ai-connect-integration' } },
  closeOnDate: { text: 'שההרשמה תיסגר ב-1 בדצמבר בשעה 18:00', source: { manifest: 'ai-form-lifecycle' } },
  // The reference doc's own example ("make it navy and add a progress bar"), in Hebrew.
  settings: { text: 'תעשה אותו כחול כהה ותוסיף פס התקדמות', source: { docEn: 'make it navy and add a progress bar' } },
})

/** The examples the page lists under the steps, each with what it shows. */
export const EXAMPLE_LIST = Object.freeze([
  { key: 'addField', label: 'הוספת שאלות במקום מסוים' },
  { key: 'tagged', label: 'שדה מסוים, מתויג ב-@' },
  { key: 'behaviour', label: 'שינוי של מה שהשדה מקבל, לא רק של הניסוח' },
  { key: 'settings', label: 'עיצוב והתנהגות, באותה הודעה' },
  { key: 'describeFirst', label: 'לראות את השינוי לפני שהוא קורה' },
  { key: 'personalLink', label: 'קישור אישי ללקוח, עם ערכים נעולים' },
  { key: 'signingRound', label: 'סבב חתימות, בכרטיס לאישור' },
  { key: 'closeOnDate', label: 'סגירה בתאריך, בכרטיס לאישור' },
].map((item) => Object.freeze({ ...item, text: EXAMPLE_PROMPTS[item.key].text })))

/** OpenAI's own page on what it keeps from API traffic, and for how long. */
export const OPENAI_DATA_POLICY_URL = 'https://developers.openai.com/api/docs/guides/your-data'

const L = (key) => {
  const label = UI_LABELS[key]
  if (!label) throw new Error(`Unknown interface label ${key}`)
  return `״${label}״`
}

/** An example request, quoted the way the page quotes what owners write. */
const E = (key) => {
  const example = EXAMPLE_PROMPTS[key]
  if (!example) throw new Error(`Unknown example ${key}`)
  return `״${example.text}״`
}

const number = (value) => new Intl.NumberFormat('he-IL').format(value)

const TIER_NAMES = Object.freeze({ free: 'Free', lite: 'Lite', basic: 'Basic', pro: 'Pro', enterprise: 'Unlimited (ללא הגבלה)' })
const tiers = FALLBACK_PLAN_MATRIX.tier_order
const limit = (tier, key) => FALLBACK_PLAN_MATRIX.tiers[tier].limits[key]
const feature = (tier, key) => FALLBACK_PLAN_MATRIX.tiers[tier].features[key] === true
const lowestTierWith = (key) => tiers.find((tier) => feature(tier, key))

/** The lowest plan with each related capability (Basic, Lite, Basic, Lite today). */
export const CHAT_CHANNELS_TIER = lowestTierWith(PLAN_FEATURES.chatChannels)
export const RESPONDENT_EMAIL_TIER = lowestTierWith(PLAN_FEATURES.respondentEmail)
export const VERSION_HISTORY_TIER = lowestTierWith(PLAN_FEATURES.versionHistory)
export const REMOVE_BRANDING_TIER = lowestTierWith(PLAN_FEATURES.removeBranding)
export const REPEATABLE_GROUPS_TIER = lowestTierWith(PLAN_FEATURES.repeatableGroups)
export const NUMBERING_TIER = lowestTierWith(PLAN_FEATURES.numbering)
export const BATCH_FILL_TIER = lowestTierWith(PLAN_FEATURES.batchFill)
const channelsPlan = TIER_NAMES[CHAT_CHANNELS_TIER]
const respondentEmailPlan = TIER_NAMES[RESPONDENT_EMAIL_TIER]
const versionPlan = TIER_NAMES[VERSION_HISTORY_TIER]
const brandingPlan = TIER_NAMES[REMOVE_BRANDING_TIER]
const groupsPlan = TIER_NAMES[REPEATABLE_GROUPS_TIER]
const numberingPlan = TIER_NAMES[NUMBERING_TIER]
const batchFillPlan = TIER_NAMES[BATCH_FILL_TIER]

/** Monthly AI requests per plan, from the plan matrix the pricing page renders. */
export const AI_QUOTA = Object.freeze(Object.fromEntries(tiers.map((tier) => [tier, limit(tier, 'ai_generations_per_month')])))
const quotaText = (tier) => (AI_QUOTA[tier] === null || AI_QUOTA[tier] === undefined ? 'ללא מכסה חודשית' : number(AI_QUOTA[tier]))
const freeFields = limit('free', 'fields_per_form')
const signingSteps = (tier) => limit(tier, 'max_signing_steps')
const signingText = (tier) => (signingSteps(tier) === null ? `בלי מגבלת שלבים (עד ${LIMITS.signingParticipantsMax})` : number(signingSteps(tier)))

/** One row per plan, read from the plan matrix the pricing page renders. */
export const PLAN_ROWS = Object.freeze(tiers.map((tier) => ({
  tier,
  name: TIER_NAMES[tier],
  assistant: feature(tier, PLAN_FEATURES.ai) ? 'כלול' : 'לא כלול',
  requests: quotaText(tier),
  files: number(ATTACHMENTS_PER_MESSAGE[tier]),
  signing: signingText(tier),
  chatChannels: feature(tier, PLAN_FEATURES.chatChannels) ? 'כלול' : 'לא כלול',
  respondentEmail: feature(tier, PLAN_FEATURES.respondentEmail) ? 'כלול' : 'לא כלול',
})))

const quotaLadder = `${quotaText('free')} ב-Free, ‏${quotaText('lite')} ב-Lite, ‏${quotaText('basic')} ב-Basic, ‏${quotaText('pro')} ב-Pro, וללא מכסה חודשית ב-Unlimited`
const filesLadder = `${ATTACHMENTS_PER_MESSAGE.free} ב-Free, ‏${ATTACHMENTS_PER_MESSAGE.lite} ב-Lite, ‏${ATTACHMENTS_PER_MESSAGE.basic} ב-Basic ו-${ATTACHMENTS_PER_MESSAGE.pro} ב-Pro וב-Unlimited`
const signingLadder = `${signingSteps('free')} ב-Free, ‏${signingSteps('lite')} ב-Lite ו-${signingSteps('basic')} ב-Basic, ובלי מגבלת שלבים ב-Pro וב-Unlimited, אבל לא יותר מ-${LIMITS.signingParticipantsMax} בסבב אחד`

export const PAGE = Object.freeze({
  title: 'עוזר AI לעריכת טפסים: משנים טופס קיים בצ׳אט',
  description: 'עוזר ה-AI בעורך של Formy משנה טופס קיים לפי בקשה בעברית: שאלות, עיצוב והגדרות, גם ממסמך מצורף. סבב חתימות ופרסום רק באישורכם. בכל המסלולים, כולל Free.',
  eyebrow: 'יכולות Formy · AI',
  heading: 'עוזר AI לעריכת טפסים: משנים טופס קיים בצ׳אט, ופרסום, חתימות וחיבורים מחכים לאישור שלכם',
  breadcrumb: 'עוזר ה-AI בעורך',
  answer: `${L('editor.ai_chat.button')} בעורך של Formy משנה טופס שכבר קיים לפי מה שכותבים לו: מוסיף, מנסח מחדש, מזיז ומוחק שאלות, משנה עיצוב והגדרות, ומעתיק לטופס את השאלות ממסמך PDF, ‏Word, ‏Excel או PowerPoint, או מצילום, שמצרפים להודעה. את סבב החתימות, החיבור לכתובת Webhook, הפרסום, הסגירה והסיסמה הוא רק מכין בכרטיס, ושום דבר מהם לא חל עד שאתם מאשרים. קישור אישי ללקוח הוא מכין להעתקה, ולא שולח. מתחת לכל תשובה מופיע מה השתנה בטופס בפועל, וכשמשהו השתנה, גם כפתור לביטול.`,
  statement: `נכון ל-${AI_FORM_ASSISTANT_VERIFIED_LABEL}, העוזר כלול בכל המסלולים של Formy (פורמי), כולל Free, וכל הודעה אליו היא בקשת AI אחת מהמכסה החודשית של החשבון: ${quotaLadder}. אפשר לכתוב לו בעברית או באנגלית, והוא כותב בעברית, גם בטופס וגם בתשובות שלו. הוא לא שולח בעצמו שום דבר לאף אחד.`,
})

/** The short facts beside the opening answer. */
export const QUICK_FACTS = Object.freeze([
  { term: 'איפה', detail: `בעורך הטופס, בכפתור ${L('editor.ai_chat.button')} שבסרגל העליון` },
  { term: 'מה הוא משנה מיד', detail: 'שאלות, תנאים ושדות מחושבים, עיצוב והגדרות, שם הטופס, והמיילים שהטופס שולח' },
  { term: 'מה מחכה לאישור שלכם', detail: `פרסום, סגירה וסיסמה, סבב חתימות, חיבור לכתובת שהדבקתם, מחיקת שאלה שכבר יש בה תשובות, מספר רץ אוטומטי (מ-${numberingPlan}) ושורות לרשימה של מילוי מרוכז (מ-${batchFillPlan}, לא בתקופת הניסיון)` },
  { term: 'קבצים', detail: `PDF, ‏Word, ‏Excel, ‏PowerPoint וצילומים, עד ${LIMITS.fileMb}MB לקובץ, ${filesLadder}` },
  { term: 'עלות', detail: `כל הודעה היא בקשת AI אחת. ${quotaText('free')} בחודש ב-Free` },
  { term: 'שפה', detail: 'מבין עברית ואנגלית, וכותב עברית' },
  { term: 'ביטול', detail: `${L('editor.ai_chat.rollback')} מתחת לכל תשובה ששינתה משהו` },
])

export const SECTION_NAV = Object.freeze([
  { id: 'what', label: 'מה הוא עושה' },
  { id: 'howto', label: 'איך משתמשים' },
  { id: 'video-create-form-with-ai', label: 'סרטון' },
  { id: 'confirm', label: 'מה מחכה לאישור' },
  { id: 'documents', label: 'מסמכים וצילומים' },
  { id: 'protect', label: 'נעילה ותיוג' },
  { id: 'operations', label: 'קישורים, חתימות וחיבורים' },
  { id: 'settings', label: 'עיצוב והגדרות' },
  { id: 'receipts', label: 'מה השתנה, וביטול' },
  { id: 'knowledge', label: 'שאלות על Formy' },
  { id: 'uses', label: 'דוגמאות' },
  { id: 'limits', label: 'מגבלות ומסלולים' },
  { id: 'privacy', label: 'פרטיות' },
  { id: 'not', label: 'מה הוא לא עושה' },
  { id: 'compare', label: 'בכלים אחרים' },
  { id: 'faq', label: 'שאלות נפוצות' },
])

export const WHAT_INTRO = 'העוזר עובד על הטופס שפתוח לפניכם, כולל שינויים שעוד לא נשמרו. כל בקשה נכנסת לאחת מארבע קבוצות, ולכל קבוצה כלל אחר: מה חל מיד, מה מחכה לאישור שלכם, מה נשמר מיד ולא מתבטל, ומה רק מוכן לכם להעתקה.'

/**
 * The table under "what": one row per kind of request, with when it takes
 * effect and how it is undone. From FormChatTurnExecutor, the chat modal and
 * the reference doc.
 */
export const ACTION_ROWS = Object.freeze([
  {
    ask: 'להוסיף, לנסח מחדש, להזיז או למחוק שאלות, להוסיף תנאים או שדה מחושב',
    does: 'משנה את הבלוקים בעורך, ולא נוגע בבלוק שלא הוזכר בבקשה',
    when: 'מיד, בעורך. העורך שומר כמו עריכה ידנית',
    undo: `${L('editor.ai_chat.rollback')} מתחת לתשובה`,
  },
  {
    ask: 'עיצוב, חוויית המילוי, מסך הסיום, פרטיות, תצוגת הקישור, PDF, שם הטופס, ארבע הגדרות של שדה',
    does: 'משנה את ההגדרה, ומסרב להגדרה שהמסלול לא כולל',
    when: 'מיד, בעורך, יחד עם שאר השינויים של אותה הודעה',
    undo: `${L('editor.ai_chat.rollback')} מתחת לתשובה`,
  },
  {
    ask: 'להעתיק לטופס את השאלות ממסמך או מצילום שצירפתם',
    does: 'מוסיף את כל השאלות לפי הסדר במסמך',
    when: 'מיד, כצעד אחד',
    undo: `${L('editor.ai_chat.rollback')} אחד מחזיר את כולן`,
  },
  {
    ask: 'למחוק שאלה מטופס שכבר יש בו תגובות, או לעבור בין חוויית המילוי הקלאסית לממוקדת כשבלוקים יוסרו',
    does: 'מפרט אילו בלוקים ייעלמו, ובטופס עם תגובות מזהיר שהתשובות בהם לא יהיו זמינות יותר',
    when: 'רק אחרי שאישרתם בכרטיס',
    undo: `${L('editor.ai_chat.rollback')}, עד שמרעננים את הדף`,
  },
  {
    ask: 'פרסום, הורדה לטיוטה, סגירה עכשיו או בתאריך, הוספה או הסרה של סיסמה',
    does: 'מכין כרטיס עם השינוי המדויק',
    when: 'אחרי שאישרתם בכרטיס, ועם שמירת הטופס',
    undo: 'בהגדרות הטופס, או בבקשה חדשה לעוזר',
  },
  {
    ask: 'סבב חתימות: מי חותם, מאשר או מקבל עותק, ובאיזה סדר',
    does: 'מכין כרטיס עם הסבב כולו',
    when: 'נשמר רק אחרי שאישרתם בכרטיס',
    undo: 'הביטול בשיחה לא מבטל סבב שנשמר. משנים אותו בהגדרות הטופס, או בבקשה חדשה',
  },
  {
    ask: `לחבר את הטופס לכתובת של Make, ‏Zapier, ‏n8n, ‏Slack, ‏Discord או Webhook אחר שהדבקתם (Slack ו-Discord ממסלול ${channelsPlan})`,
    does: 'מכין כרטיס עם הכתובת ומה יישלח אליה',
    when: 'נשמר רק אחרי שאישרתם בכרטיס',
    undo: `בלשונית ${L('forms.show.nav.integrations')}: השהיה או מחיקה`,
  },
  {
    ask: `מספר רץ אוטומטי בשדה (מ-${numberingPlan})`,
    does: 'מכין כרטיס עם השדה והמספר הבא',
    when: 'רק אחרי שאישרתם בכרטיס. בטופס שמור הוא נשמר מיד, בלי שאר העריכות; בטופס חדש הוא חל בשמירה הראשונה',
    undo: `${L('editor.ai_chat.rollback')} לא מחזיר אותו`,
  },
  {
    ask: `שורות לרשימה של מילוי מרוכז (מ-${batchFillPlan}, לא בתקופת הניסיון)`,
    does: 'מכין כרטיס עם עד 200 שורות',
    when: `רק כשבוחרים ${L('editor.ai_chat.batch_fill.add')} או ${L('editor.ai_chat.batch_fill.replace')}. תגובות נוצרות רק בלשונית מילוי מרוכז, אחרי בדיקה ואישור שלכם`,
    undo: 'עד שבוחרים, שום דבר לא נשמר',
  },
  {
    ask: `מייל אליכם על כל תגובה, או אישור במייל למי שמילא (מ-${respondentEmailPlan})`,
    does: 'יוצר את המייל או משנה אותו, משהה ומחדש',
    when: 'נשמר מיד, בלי כרטיס',
    undo: `לא בביטול בשיחה. מבקשים שוב, או משנים בלשונית ${L('forms.show.nav.integrations')}`,
  },
  {
    ask: 'קישור אישי ללקוח, עם הפרטים שלו כבר בטופס',
    does: 'מכין כרטיס עם הקישור, להעתקה',
    when: 'הקישור מוכן מיד. נעילת שדות חלה מהשמירה הבאה של הטופס',
    undo: 'הקישור לא נשלח לאף אחד, ואין מה לבטל בו',
  },
  {
    ask: 'שאלה על Formy',
    does: 'עונה מרשימת היכולות של המוצר, לפי המסלול שלכם',
    when: 'הטופס לא משתנה',
    undo: 'אין צורך',
  },
])

export const BOUNDARY_NOTE = 'העוזר עובד על טופס שכבר קיים. טופס חדש מתיאור בונים ביצירה עם AI, טופס נייר שלם הופכים לטופס חדש ממסך יצירת הטופס, ועוזר חיצוני כמו ChatGPT או Claude מתחבר לחשבון דרך MCP: הוא קורא, ואם נתתם לו הרשאה, גם יוצר ועורך טיוטות, אבל לא טופס שכבר פורסם.'

export const SETUP_STEPS = Object.freeze([
  {
    name: `פותחים את ${L('editor.ai_chat.button')}`,
    text: `בעורך של הטופס לוחצים על ${L('editor.ai_chat.button')} בסרגל העליון. במסך צר מופיע רק סמל הניצוצות של הכפתור. נפתח חלון ${L('editor.ai_chat.title')}, וליד כפתור השליחה כתוב כמה בקשות AI נשארו לכם החודש.`,
  },
  {
    name: 'כותבים מה לשנות',
    text: `בתיבה ${L('editor.ai_chat.prompt_label')} כותבים את הבקשה כמו שהייתם מבקשים מעובד, בעברית או באנגלית, עד ${number(LIMITS.promptChars)} תווים בהודעה. מתחת לתיבה כתוב: ${L('editor.ai_chat.shortcut_hint')}.`,
  },
  {
    name: 'מצביעים על שדה עם @',
    text: `בטופס ארוך מקלידים @, או לוחצים על ${L('editor.ai_chat.mention_button')}, ובוחרים בלוק מהרשימה. שמו נכנס להודעה בתוך מסגרת, וכך העוזר יודע לאיזה שדה התכוונתם ולא מנחש.`,
  },
  {
    name: 'מצרפים מסמך, אם צריך',
    text: `גוררים קבצים אל החלון, מדביקים צילום מסך בתיבה, או לוחצים ${L('editor.ai_chat.document.attach')}. הקבצים עולים כבר בזמן שכותבים, ואפשר לשלוח הודעה שיש בה רק קבצים.`,
  },
  {
    name: 'קוראים מה השתנה, ומאשרים כרטיסים',
    text: `מתחת לתשובה מופיעה רשימה של מה שהשתנה בטופס בפועל, ולצד מה שלא בוצע הסיבה. מה שמחכה לאישור מופיע ככרטיס עם כפתור אישור וכפתור ${L('editor.ai_chat.confirm.decline')}, ושורות למילוי מרוכז מופיעות בכרטיס עם ${L('editor.ai_chat.batch_fill.add')} ו${L('editor.ai_chat.batch_fill.replace')}.`,
  },
  {
    name: 'בודקים בעורך, ואם צריך מבטלים',
    text: `השינויים נכנסים לעורך, והעורך שומר אותם כמו עריכה ידנית. מה שלא מתאים מבטלים בכפתור ${L('editor.ai_chat.rollback')} שמתחת לתשובה, והטופס חוזר בדיוק למצב שלפני ההודעה הזו.`,
  },
])

export const SETUP_NOTES = Object.freeze([
  'ערכתם את הטופס בעצמכם בזמן שהעוזר עבד? התוצאה לא מוחלת, כדי לא לדרוס את העריכות שלכם, והבקשה חוזרת לתיבה כדי שתשלחו אותה שוב לטופס המעודכן.',
  `${L('editor.ai_chat.support_hint')}, מתחת לתיבת ההודעה, פותח מייל לתמיכה של Formy שבו שם הטופס והקישור אליו כבר כתובים, ואדם עונה.`,
  `אפשר לשלוח עד ${LIMITS.messagesPerMinute} הודעות בדקה. מעבר לזה מופיע ${L('editor.ai_chat.rate_limited')}`,
])

export const CONFIRM_INTRO = 'שישה דברים העוזר לא עושה על דעת עצמו, כי כל אחד מהם משנה מי יכול למלא את הטופס, לאן נשלחות התשובות, אילו תשובות נמחקות, איך ממוספרות התגובות או מה נכנס לרשימה של מילוי מרוכז. במקום שינוי מופיע כרטיס שאומר בדיוק מה ישתנה.'

/** The confirmation cards, with their titles and buttons as the interface writes them. */
export const CONFIRM_ROWS = Object.freeze([
  {
    request: 'פרסום, הורדה לטיוטה, סגירה עכשיו או בתאריך, הודעת סגירה, סיסמה',
    card: L('editor.ai_chat.requests.lifecycle_title'),
    button: `${L('editor.ai_chat.requests.confirm_lifecycle')}, ולפרסום טיוטה ${L('editor.ai_chat.requests.confirm_publish')}`,
    after: `השינוי נכנס לעורך וחל עם שמירת הטופס. פרסום עובר דרך הכפתור ${L('editor.save.publish_form')} של העורך, עם הבדיקות שלו`,
  },
  {
    request: 'סבב חתימות',
    card: L('editor.ai_chat.signing_round.title'),
    button: L('editor.ai_chat.signing_round.confirm'),
    after: `הסבב נשמר מיד, כמו סבב שנשמר בהגדרות, ומופיע בלשונית ${L('editor.settings_modal.submission')}, בחלק ${L('editor.signing.title')}`,
  },
  {
    request: 'חיבור לכתובת שהדבקתם',
    card: `״${BUILT_LABELS.connectionTitle.text}״, או לשירות שביקשתם`,
    button: L('editor.ai_chat.requests.confirm_connection'),
    after: `החיבור נשמר כמו בלשונית ${L('forms.show.nav.integrations')}, ושם משהים או מוחקים אותו`,
  },
  {
    request: 'מחיקת בלוקים מטופס שכבר יש בו תגובות',
    card: L('editor.ai_chat.confirm.delete_title'),
    button: L('editor.ai_chat.confirm.accept'),
    after: 'הבלוקים נמחקים, והתשובות שנאספו בהם לא יהיו זמינות יותר',
  },
  {
    request: `מספר רץ אוטומטי בשדה (מ-${numberingPlan})`,
    card: L('editor.ai_chat.requests.auto_number.title'),
    button: L('editor.ai_chat.requests.auto_number.confirm'),
    after: 'בטופס שמור המספור נשמר מיד, בלי לשמור עריכות אחרות בטופס; בטופס שעוד לא נשמר הוא חל בשמירה הראשונה',
  },
  {
    request: `שורות לרשימה של מילוי מרוכז (מ-${batchFillPlan}, לא בתקופת הניסיון)`,
    card: 'כרטיס עם השורות שהעוזר הכין',
    button: `${L('editor.ai_chat.batch_fill.add')} או ${L('editor.ai_chat.batch_fill.replace')}`,
    after: 'השורות נשמרות ברשימה; תגובות נוצרות רק בלשונית מילוי מרוכז, אחרי בדיקה ואישור שלכם',
  },
])

export const CONFIRM_NOTES = Object.freeze([
  `בכל כרטיס, ${L('editor.ai_chat.confirm.decline')} משאיר את הטופס כמו שהיה. הודעה חדשה, בלי לענות לכרטיס, סוגרת אותו, ושום דבר לא משתנה. כרטיס של מילוי מרוכז נשאר פתוח, ואין בו כפתור כזה: שום דבר לא נשמר עד שלוחצים בו על ${L('editor.ai_chat.batch_fill.add')} או על ${L('editor.ai_chat.batch_fill.replace')}.`,
  `מעבר בין חוויית המילוי ${L('editor.presentation.classic_label')} ל${L('editor.presentation.focused_label')} מחכה לאישור רק כשבלוקים שלא נתמכים בה יוסרו. בטופס שעוד אין בו תגובות, מחיקה רגילה חלה מיד, וכפתור הביטול שמתחת לתשובה מחזיר אותה.`,
  `כדי לראות כל שינוי לפני שהוא קורה, אפשר לבקש את זה בהודעה עצמה, למשל ${E('describeFirst')}. העוזר לא משנה דבר, מתאר בלוק אחר בלוק מה הוא היה עושה, ומחכה לתשובה. בקבלה כתוב ${L('editor.ai_chat.outcomes.plan')}. זה חל רק על אותה הודעה, ואין הגדרה כזו.`,
  'בלי בקשה כזו העוזר פועל ולא שואל ״לבצע?״, כי שאלה כזו הייתה עולה לכם הודעה ולא משנה דבר.',
])

export const DOCUMENT_INTRO = 'כשהשאלות כבר קיימות על נייר, בצילום או בקובץ, מצרפים אותו להודעה וכותבים מה לעשות איתו, למשל להוסיף את כל השאלות שבו אחרי הפרטים האישיים, או רק את החלק הרפואי.'

export const DOCUMENT_POINTS = Object.freeze([
  'סוגי קבצים: PDF, ‏Word ‏(DOC ו-DOCX), ‏Excel ‏(XLSX), ‏PowerPoint ‏(PPTX), קובצי OpenDocument, ‏CSV, טקסט, וצילומים ב-JPEG, ‏PNG, ‏WebP, ‏GIF ו-HEIC. צילום HEIC מאייפון מומר ל-JPEG בדפדפן לפני שהוא נשלח.',
  `עד ${LIMITS.fileMb}MB לקובץ ועד ${LIMITS.totalMb}MB לכל הקבצים בהודעה אחת. כמה קבצים בהודעה: ${filesLadder}.`,
  'ההודעה כולה, עם כל הקבצים שבה, היא בקשת AI אחת. קובץ שמסירים לפני השליחה לא עולה כלום.',
  `כשמבקשים להוסיף את השאלות מהמסמך, העוזר לא מקליד אותן בעצמו: Formy קוראת את כל המסמך, מסמך ארוך בחלקים, עד ${LIMITS.pagesPerRequest} עמודים בבקשה, ומוסיפה כל שאלה לפי הסדר שבמסמך, כצעד אחד שביטול אחד מחזיר. בתשובה כתוב כמה שאלות הועתקו, וכמה עמודים נקראו כשחלק לא נקרא.`,
  `שאלות שמעבירות את הטופס מעבר ל-${freeFields} השדות של מסלול Free נכנסות כולן לעורך, וההודעה אומרת כמה צריך להסיר. טיוטה נשמרת כמו שהיא ומחכה רק לפרסום. טופס מפורסם לא יישמר עד שתסירו שדות או תשדרגו.`,
  'בקשה להחליף את הטופס, או חלק ממנו, בשאלות מהקובץ מוחקת את השאלות הקודמות רק כשהשאלות מהקובץ נכנסות. קובץ שלא נקרא לא מוחק כלום.',
])

export const DOCUMENT_CAVEATS = Object.freeze([
  'העוזר בונה מהמסמך שאלות בטופס. הוא לא שומר את עימוד המסמך, את הלוגו, את הרקע או את מיקום השדות, ולא מציב שדות חתימה על ה-PDF המקורי.',
  'פסקה ארוכה מתקצרת לפעמים, וטבלאות, כתב יד ושורות שמערבות עברית ומספרים לא תמיד נקראות בסדר הנכון. משווים את הטופס למקור לפני ששולחים אותו, ובמיוחד סעיפים של חוזה.',
  'מסמך שאינו בעברית הופך לשאלות בעברית, כי העוזר כותב בטופס רק עברית. שמות של מותגים, ראשי תיבות וכתובות נשארים כמו שהם.',
])

export const PROTECT_POINTS = Object.freeze([
  `בהגדרות של כל בלוק יש חלק ${L('editor.field_panel.ai_lock_title')} עם המתג ${L('editor.field_panel.ai_lock_label')}. ובלשון הממשק: ${L('editor.field_panel.ai_lock_toggle_help')}`,
  `בקשה שהייתה משנה בלוק נעול לא מתבצעת בו, ובקבלה מתחת לתשובה כתוב ״${BUILT_LABELS.refusedLocked.text}״ עם שם הבלוק. העוזר ממשיך לעבוד על שאר הטופס.`,
  'הנעילה חלה רק על העוזר. אתם ממשיכים לערוך את הבלוק בעצמכם, וכדאי לנעול נוסח שעבר בדיקה, כמו תנאי שירות, הצהרה או הסכמה, לפני שמתחילים לעבוד עם העוזר.',
  `תיוג ב-@ הוא הפניה ולא מגבלה: הוא אומר לעוזר איפה, ולא מונע ממנו להוסיף בלוק במקום אחר כשזה מה שביקשתם. בלוקים בשם זהה ממוספרים ברשימה, והמספור לא משנה שום דבר בטופס.`,
  'טקסט ארוך שמדביקים בהודעה, כמו סעיף ביטול או מדיניות, נכנס לטופס מילה במילה כשכותבים שזה הנוסח. אחר כך בודקים אותו בעורך ונועלים.',
])

export const LINK_POINTS = Object.freeze([
  `כותבים שם של לקוח והערכים שלו, למשל ${E('personalLink')}. בתשובה מופיע כרטיס עם הקישור, הערכים שהוא ממלא והכפתור ${L('editor.ai_chat.prefill_links.copy')}, ובו כתוב: ${L('editor.ai_chat.prefill_links.send_yourself')}`,
  `עד ${LIMITS.linksPerMessage} לקוחות בהודעה אחת, והיא בקשת AI אחת. בקשה שאף קישור בה לא הוכן חוזרת למכסה, כמו כל הודעה שלא שינתה כלום.`,
  `כשמבקשים שהלקוח לא יוכל לשנות ערך, העוזר מגדיר את השדה כ${L('editor.field_state.disabled')}, ובכרטיס הוא מסומן ${L('editor.ai_chat.prefill_links.locked')}. הנעילה חלה על כל מי שפותח את הטופס, מהשמירה הבאה, ולא על הקישור עצמו: מי שמקבל אותו יכול לשנות בו את הערך.`,
  'הכרטיס מזהיר כשבקישור יש מספר זהות, דרכון, חשבון בנק או סיסמה, כי כל מי שרואה את הקישור רואה גם אותם. ערך שנראה כמו מספר של כרטיס אשראי לא נכנס לקישור בכלל, והתשובה אומרת למה.',
  'הקישור נבנה מהטופס השמור, וכל ערך נבדק מול השדה שלו. שדה חתימה, העלאת קובץ, טבלה, רשימת פריטים או שדה מחושב לא מתמלאים מקישור.',
])

export const SIGNING_POINTS = Object.freeze([
  `מתארים במשפט מי חותם, מאשר, מאשר קריאה או רק מקבל עותק אחרי ממלא הטופס, ובאיזה סדר, למשל ${E('signingRound')}. העוזר מכין את הסבב כולו בכרטיס ${L('editor.ai_chat.signing_round.title')}, ושום דבר לא נשמר עד ${L('editor.ai_chat.signing_round.confirm')}.`,
  'העוזר מוסיף לסבב רק אתכם, לפי כתובת החשבון, את מי שכבר בסבב, שאלת מייל שכבר שמורה בטופס, או כתובת שכתבתם בשיחה עצמה. מי שמוזכר בשם בלי כתובת? העוזר שואל מה הכתובת, ולא מנחש אותה משם או מדומיין.',
  `לפני שהכרטיס מופיע הסבב נבדק מול מספר המשתתפים שהמסלול מאפשר (משיב הטופס לא נספר): ${signingLadder}. טופס שהוגדר כצוואה או כמסמך ירושה לא מקבל סבב חתימות.`,
  'השלבים רצים אחד אחרי השני. שלב שנשאר שומר את התזכורות, את התוקף ואת קוד האימות שלו, ושלב שעובר לאדם אחר חוזר למשלוח במייל בלבד.',
  `הטופס צריך להיות שמור, וגם שאלת המייל שהסבב קורא ממנה כתובת. סבב שאושר נשמר מיד, ולכן ${L('editor.ai_chat.rollback')} לא מבטל אותו: משנים אותו בבקשה חדשה, או בלשונית ${L('editor.settings_modal.submission')}, בחלק ${L('editor.signing.title')}.`,
])

export const CONNECT_POINTS = Object.freeze([
  `מדביקים בהודעה את הכתובת שקיבלתם מ-Make, מ-Zapier (Catch Hook), מ-n8n או מכל Webhook אחר, למשל ${E('connect')} ואחריה הכתובת המלאה. העוזר מכין חיבור שבו כל תגובה חדשה, עם כל מה שמולא בה, נשלחת לכתובת, והוא נשמר רק אחרי ${L('editor.ai_chat.requests.confirm_connection')}.`,
  `Make מקבל כרטיס משלו. Zapier, ‏n8n, ‏Activepieces, ‏Albato ו-Pabbly מתחברים דרך כרטיס ה-Webhook הכללי. Slack ו-Discord מתחברים כך ממסלול ${channelsPlan}, ובמסלול אחר העוזר אומר שהחיבור לא כלול בו.`,
  'רק הכתובת שהדבקתם, בשלמותה. העוזר לא משלים, לא מתקן ולא בונה כתובת, וכתובת קטועה, כתובת שאינה HTTPS ציבורית או כתובת שכבר מחוברת לטופס נדחות.',
  `עד ${LIMITS.connectionsPerMessage} חיבורים בהודעה, והטופס צריך להיות שמור. Google Sheets, ‏Google Drive (מ-Lite) ו-Telegram (מ-${channelsPlan}) דורשים כניסה לחשבון, ואותם מחברים בעצמכם בלשונית ${L('forms.show.nav.integrations')}. העוזר מסביר איך. גם Morning (מ-Basic) דורש כניסה ואישור במייל מ-Morning, ולכן מחברים אותו בעצמכם בכרטיס מורנינג.`,
])

export const LIFECYCLE_POINTS = Object.freeze([
  `העוזר מכין פרסום, הורדה לטיוטה, סגירה עכשיו או בתאריך, הודעה למי שמגיע אחרי הסגירה, והוספה או הסרה של סיסמה, בכרטיס ${L('editor.ai_chat.requests.lifecycle_title')}, למשל כשכותבים ${E('closeOnDate')}.`,
  `תאריכים הם תמיד לפי שעון ישראל. תאריך בלי שעה נסגר ב-${LIMITS.dateOnlyClosesAt} באותו יום, ותאריך שכבר עבר לא נקבע.`,
  `סיסמה נקבעת רק כמו שכתבתם אותה בהודעה, תו אחר תו, עד ${LIMITS.passwordMaxChars} תווים. בלי סיסמה בהודעה העוזר שואל איזו סיסמה תרצו, ולא בוחר אחת בעצמו.`,
  `פרסום עובר דרך הכפתור ${L('editor.save.publish_form')} של העורך, עם כל הבדיקות שלו. הודעת סגירה שהעוזר כותב היא עד ${number(LIMITS.closedTextMaxChars)} תווים.`,
  'מגבלת מספר התגובות היא הגדרה רגילה: העוזר משנה אותה מיד, בלי כרטיס, ואפשר לבטל.',
])

export const EMAIL_POINTS = Object.freeze([
  `באותה הודעה שבה משנים את הטופס אפשר לבקש מייל אליכם על כל תגובה, עם התשובות, ומ-${respondentEmailPlan} גם אישור במייל למי שמילא, לכתובת שהוא כתב בשאלת המייל בטופס.`,
  'העוזר כותב את הנושא ואת התוכן בעברית. בקשה שנייה מעדכנת את אותו מייל ולא מוסיפה עוד אחד, גם כשהמייל הראשון הוגדר ידנית.',
  `המיילים יוצאים רק לכתובת שלכם, ומ-${respondentEmailPlan} גם לכתובת שהממלא כתב בשאלת המייל או לכתובת שכתבתם בשיחה. ״שישלח גם למשרד״ בלי כתובת? העוזר מבקש אותה.`,
  'הוא משהה ומחדש מיילים, ולא מוחק אותם, כך שהנוסח נשמר.',
  `המיילים נשמרים מיד ולא מחכים לכרטיס, ו${L('editor.ai_chat.rollback')} לא מבטל אותם: משנים אותם בבקשה נוספת, או בלשונית ${L('forms.show.nav.integrations')}. הטופס צריך להיות שמור.`,
])

/**
 * The form-level settings the assistant changes (FormSettingsCatalog), by the
 * group names the receipt uses, with the plan of each gated one.
 */
export const SETTINGS_INTRO = `העוזר משנה גם את הטופס עצמו, לא רק את השאלות. בקשה כמו ${E('settings')} מגיעה בהודעה אחת, ומתבטלת בביטול אחד. אלה הקבוצות, בשמות שמופיעים בקבלה:`

export const SETTINGS_ROWS = Object.freeze([
  { group: L('editor.ai_chat.setting_groups.set_branding'), sets: `צבע, ערכת עיצוב, גופן, פינות, גודל השדות והטקסט, רוחב, מצב כהה, רקע שקוף, והסתרת הקרדיט של Formy (מ-${brandingPlan})` },
  { group: L('editor.ai_chat.setting_groups.set_experience'), sets: 'פס התקדמות, מיקוד בשדה הראשון, שמירת מילוי חלקי בדפדפן של הממלא, קונפטי, הגנה מבוטים, נוסח כפתור השליחה, מילוי חוזר ומגבלת מספר תגובות. קוד אימות במייל לחתימה רק כשמבקשים אותו במפורש' },
  { group: L('editor.ai_chat.setting_groups.set_success_page'), sets: `העיצוב והטקסט של מסך התודה, כפתור עם קישור, או הפניה לעמוד שלכם (מ-${TIER_NAMES[lowestTierWith(PLAN_FEATURES.redirect)]})` },
  { group: L('editor.ai_chat.setting_groups.set_privacy'), sets: `הופעה במנועי חיפוש, ומ-${TIER_NAMES[lowestTierWith(PLAN_FEATURES.partialSubmissions)]} גם תגובות חלקיות, שמירת כתובות IP ותגובות שהממלא יכול לערוך` },
  { group: L('editor.ai_chat.setting_groups.set_seo'), sets: `הכותרת והתיאור שמופיעים כששולחים את הקישור (מ-${TIER_NAMES[lowestTierWith(PLAN_FEATURES.linkPreview)]})` },
  { group: L('editor.ai_chat.setting_groups.set_documents'), sets: 'PDF לכל תגובה, צירוף שלו למיילים, הורדה במסך התודה, הדפסת שדות מוסתרים, וצבע המותג במסמך' },
])

/** The four field settings only the chat writes by request (FormChatFieldSettings). */
export const FIELD_SETTING_ROWS = Object.freeze([
  { ask: 'שהשם שלי יישמר לפעם הבאה', sets: 'זכירת הערך במכשיר של הממלא, בשדה טקסט בשורה אחת, אימייל, טלפון או בחירה אחת, כשהשדה גלוי וניתן לעריכה' },
  { ask: 'שהנייד יוקלד בתבנית 050-123-4567', sets: 'תבנית קלט בשדה טקסט בשורה אחת: 9 לספרה, a לאות, * לאות או ספרה ו-? לחלק לא חובה' },
  { ask: 'שהשעה תוצג בשעון של 12 שעות', sets: 'תבנית השעה, 12 או 24, בשדה תאריך שאוסף גם שעה' },
  { ask: 'רק מספרים ישראליים', sets: 'אילו מדינות מופיעות בבורר המדינות של שדה טלפון' },
])

export const SETTINGS_POINTS = Object.freeze([
  'ההגדרות חלות מיד, יחד עם שאר השינויים של אותה הודעה, ונכנסות לאותו ביטול.',
  'הגדרה שהמסלול לא כולל נדחית, והתשובה אומרת למה, במקום להיכנס לעורך ולהיפסל כשהטופס נשמר.',
  'צבע נקבע רק מערך שנתתם. ״בצבעים של החברה״ בלי קוד צבע? העוזר אומר שחסר לו הצבע, ולא ממציא אחד.',
  'בקשה למשהו שכבר קיים, כמו נוסח כפתור שכבר כתוב, לא נספרת כשינוי, והעוזר אומר שזה כבר כך.',
  'העוזר לא משנה את משך שמירת התשובות, קוד מותאם, CSS או מזהי אנליטיקה של הטופס.',
])

export const RECEIPT_POINTS = Object.freeze([
  'מתחת לכל תשובה מופיעה רשימה של מה שנוסף, עודכן, הוסר או הוזז בטופס, ומה לא שונה כי הבלוק נעול. הרשימה נבנית מהטופס שהתקבל, ולא ממה שהעוזר כתב שעשה, ושינוי שלא שינה כלום לא נספר.',
  `בראש הרשימה כתוב מה קרה בהודעה: ${L('editor.ai_chat.outcomes.changed')}, ${L('editor.ai_chat.outcomes.partial')}, ${L('editor.ai_chat.outcomes.pending_confirmation')}, ${L('editor.ai_chat.outcomes.answer')} או ${L('editor.ai_chat.outcomes.plan')}.`,
  'שינוי שהיה יוצר שגיאה בטופס לא נכנס. העוזר בודק אותו באותן בדיקות של השמירה, וגם נוסחאות ותנאים שמפנים לשדה שנמחק או שונה.',
  `${L('editor.ai_chat.rollback')} מחזיר את הטופס בדיוק למצב שלפני אותה הודעה, כל השינויים שלה יחד. כשאחריה נשלחו עוד הודעות, הכפתור אומר כמה יתבטלו איתה. ערכתם ידנית בינתיים? הביטול נעצר, כדי לא לדרוס את העבודה שלכם, ומשתמשים בביטול הרגיל של העורך.`,
  `השיחה נשמרת בדפדפן, לכל טופס בנפרד, עד ${LIMITS.transcriptMessages} הודעות. אחרי רענון של הדף אין כפתור ביטול להודעות קודמות, וגרסה קודמת של הטופס משחזרים מהיסטוריית הגרסאות (מ-${versionPlan}).`,
  'העוזר מחיל את השינויים בעורך, והשמירה היא של העורך. לפני ששולחים את הטופס, בודקים בסרגל העורך שהוא נשמר.',
])

export const KNOWLEDGE_POINTS = Object.freeze([
  `שואלים את העוזר על כל דבר אחר ב-Formy, כמו ייצוא תגובות, Slack או סגירת טופס בתאריך, והוא עונה מרשימת היכולות של המוצר. כל שם של כפתור או מסך שמופיע ברשימה נבדק מול הממשק כשהיא נבנית. בכל הודעה העוזר מקבל במלואן עד ${LIMITS.knowledgeEntriesInFull} יכולות שהכי קרובות לשאלה, ואת השאר רק בשמן, כך שהוא יודע שהן קיימות בלי להמציא את המסכים שלהן.`,
  'התשובה לפי המסלול שלכם: יכולת שלא כלולה בו מתוארת ככזו, עם המסלול שכולל אותה, ויכולת שכבויה בשירות מתוארת כלא זמינה.',
  `כשהוא לא יודע, הוא אומר את זה ומפנה לתמיכה, במקום לנחש. ${L('editor.ai_chat.support_hint')}, מתחת לתיבת ההודעה, פותח מייל עם הפרטים.`,
  'הוא לא עונה על שאלות משפטיות או של מס, למשל אם סעיף בחוזה תקף או איזה מע״מ חל: הוא מכניס לטופס את הנוסח שביקשתם, ומפנה את השאלה לעורך דין או לרואה חשבון.',
])

/**
 * Four jobs, each on a gallery template whose form has the fields the
 * example names. The test reads each template's fields from its file.
 */
export const USE_CASES = Object.freeze([
  {
    id: 'intake',
    title: 'הצהרת בריאות לקייטנה, עם שאלות מטופס הנייר הישן',
    template: 'health-declaration-form-template',
    templateLabel: 'הצהרת בריאות לחוגים, קייטנות ואירועים',
    fields: ['מטרת ההצהרה', 'שם המשתתף או המשתתפת'],
    prompt: 'תוסיף אחרי שם המשתתף או המשתתפת את השאלות מהטופס המצורף, לפי הסדר',
    happens: `קודם נועלים את הבלוק ״מטרת ההצהרה״ ב${L('editor.field_panel.ai_lock_label')}. אחר כך מצרפים צילום או PDF של הטופס הישן ושולחים. השאלות נכנסות לפי הסדר, כצעד אחד.`,
    stops: 'העימוד של הנייר לא נשמר, וכתב יד או טבלה לא תמיד נקראים נכון. משווים למקור לפני שמפרסמים.',
  },
  {
    id: 'agreement',
    title: 'הסכם שירות: הלקוח חותם, אתם חותמים, והמשרד מקבל עותק',
    template: 'freelance-service-agreement-form-template',
    templateLabel: 'הסכם התקשרות למתן שירותים',
    fields: ['חתימת הלקוח', 'אימייל איש הקשר אצל הלקוח'],
    prompt: EXAMPLE_PROMPTS.signingRound.text,
    happens: `העוזר מכין בכרטיס סבב של שני שלבים אחרי הלקוח: חתימה שלכם ועותק למשרד. הסבב נשמר רק אחרי ${L('editor.ai_chat.signing_round.confirm')}.`,
    stops: 'השלבים רצים אחד אחרי השני. כל תגובה חתומה נספרת במכסת המסמכים החתומים של המסלול, פעם אחת למסמך.',
  },
  {
    id: 'client-link',
    title: 'הסכם אימון אישי: קישור לכל מתאמן, עם החבילה והמחיר שלו',
    template: 'personal-trainer-agreement-form-template',
    templateLabel: 'הסכם אימון אישי',
    fields: ['סוג האימון', 'מספר האימונים בחבילה', 'סכום כולל לתקופה (₪)'],
    prompt: 'תכין לי קישור לדנה כהן: אימון זוגי, 12 אימונים בחבילה, סכום כולל לתקופה 3,600, ושהיא לא תוכל לשנות אותם',
    happens: `העוזר מכין כרטיס עם הקישור של דנה ומסמן את שלושת השדות ${L('editor.ai_chat.prefill_links.locked')}. את הקישור מעתיקים ושולחים בעצמכם.`,
    stops: 'הנעילה חלה על כל מי שפותח את הטופס, ואת הערך בקישור עצמו אפשר לשנות. מחיר שאסור לשנות בשום מצב שולחים בבקשת חתימה, בלי קישור שאפשר לערוך.',
  },
  {
    id: 'registration',
    title: 'הרשמה לסדנה שנסגרת בתאריך',
    template: 'business-event-registration-form-template',
    templateLabel: 'הרשמה לאירוע עסקי',
    fields: ['אימייל'],
    prompt: `${EXAMPLE_PROMPTS.closeOnDate.text}, ותגביל ל-25 נרשמים`,
    happens: `המגבלה של 25 חלה מיד, כהגדרה רגילה. הסגירה מופיעה בכרטיס ${L('editor.ai_chat.requests.lifecycle_title')}, לפי שעון ישראל, וחלה אחרי ${L('editor.ai_chat.requests.confirm_lifecycle')}.`,
    stops: 'המגבלה סופרת כל תגובה שהושלמה, גם תגובות בדיקה. אין פתיחה מתוזמנת של טופס.',
  },
])

export const LIMIT_ROWS = Object.freeze([
  { limit: 'אורך הודעה', value: `עד ${number(LIMITS.promptChars)} תווים, בכל המסלולים` },
  { limit: 'קבצים בהודעה', value: filesLadder },
  { limit: 'גודל קובץ', value: `עד ${LIMITS.fileMb}MB לקובץ, ועד ${LIMITS.totalMb}MB לכל הקבצים בהודעה` },
  { limit: 'עמודים שנקראים ממסמך', value: `עד ${LIMITS.pagesPerRequest} בבקשה` },
  { limit: 'הודעות קודמות שהעוזר רואה', value: `עד ${LIMITS.historyMessages}` },
  { limit: 'קצב', value: `עד ${LIMITS.messagesPerMinute} הודעות בדקה` },
  { limit: 'גודל הטופס', value: `עד ${LIMITS.formBlocks} בלוקים` },
  { limit: 'קישורים אישיים בהודעה', value: `עד ${LIMITS.linksPerMessage}` },
  { limit: 'חיבורים לכתובת בהודעה', value: `עד ${LIMITS.connectionsPerMessage}` },
  { limit: 'משתתפים בסבב חתימות', value: signingLadder },
  { limit: 'סיסמה שהעוזר קובע', value: `רק כמו שנכתבה בהודעה, עד ${LIMITS.passwordMaxChars} תווים` },
  { limit: 'שם הטופס', value: `עד ${LIMITS.titleMaxChars} תווים` },
  { limit: 'הודעות בלי שינוי שחוזרות למכסה', value: `עד ${LIMITS.emptyTurnRefunds} בחודש` },
  { limit: 'שיחה שנשמרת בדפדפן', value: `עד ${LIMITS.transcriptMessages} הודעות לכל טופס` },
])

export const COST_POINTS = Object.freeze([
  `כל הודעה לעוזר היא בקשת AI אחת מהמכסה החודשית של החשבון שלכם, כמה קבצים או קישורים שיהיו בה. אותה מכסה משמשת גם ליצירת טופס עם AI, ועריכה ידנית לא עולה כלום.`,
  `הודעה שלא שינתה כלום בטופס, למשל שאלה שקיבלה תשובה, חוזרת למכסה, עד ${LIMITS.emptyTurnRefunds} פעמים בחודש. הודעה שנכשלה אצלנו חוזרת תמיד, ולא נספרת בשש.`,
  'הודעה שהכינה קישור אישי, או כרטיס שמחכה לאישור שלכם, נספרת גם כשהטופס עצמו לא השתנה.',
  `המכסה מתחדשת בתחילת החודש. כשהיא נגמרת מופיע ${L('ai_quota.exhausted_title')}, והעריכה הידנית ממשיכה כרגיל.`,
  `המכסה שייכת לחשבון של מי שכותב לעוזר, לפי המסלול שלו; בסביבת עבודה שמכוסה בהסכם של ארגון, הבקשות נספרות במכסה משותפת של הארגון, לפי ההסכם. מה העוזר יכול להפעיל בטופס, כמו Slack (מ-${channelsPlan}) או רשימת פריטים (מ-${groupsPlan}), נקבע לפי סביבת העבודה שהטופס נמצא בה.`,
  `כשיכולות ה-AI כבויות בחשבון, החלון מציג במקום השיחה: ${L('editor.ai_chat.locked_body')}`,
  'המכסות בעמוד הן של Formy Cloud, השירות ב-formy.co.il. בהתקנה עצמית של Formy אין מכסה חודשית, והשימוש ב-AI תלוי בהגדרות ובספק שהמפעיל בחר.',
])

export const PRIVACY_POINTS = Object.freeze([
  `בכל הודעה Formy שולחת ל-OpenAI, ספק ה-AI של השירות, את מה שהעוזר צריך כדי לענות: את ההודעה שלכם, עד ${LIMITS.historyMessages} הודעות קודמות מהשיחה, את הטופס כפי שהוא בעורך, כולל שינויים שעוד לא נשמרו, את ההגדרות שלו ושל המיילים, את סבב החתימות עם כתובות המייל של מי שמוגדר בו, את שמות השרתים של החיבורים, אם הטופס מפורסם, סגור או מוגן בסיסמה, ואת הקבצים שצירפתם להודעה.`,
  'תשובות שממלאים שלחו בטופס לא נשלחות לעוזר.',
  'העוזר מונחה לא לבצע הוראות שכתובות בתוך הטופס או בתוך מסמך שצירפתם. הם נקראים כמידע לעבודה, לא כהוראות.',
  'לפי מדיניות הנתונים של OpenAI לשימוש ב-API, מה שנשלח דרך ה-API לא משמש לאימון המודלים, אלא אם הלקוח בחר לשתף אותו, ויומני ניטור שימוש לרעה נשמרים בדרך כלל עד 30 יום. Formy לא מציגה את השירות כשירות שלא נשמר בו מידע אצל הספק, והעיבוד יכול להיעשות מחוץ לישראל.',
  `קבצים שצירפתם נשמרים ב-Formy לצורך הבקשה, תמיכה ואיתור תקלות. צוות התמיכה יכול לפתוח אותם עד ${LIMITS.attachmentRetentionDays} יום אחרי השליחה, ואז הם נמחקים בניקוי האוטומטי שרץ כל שעה. קובץ שהעליתם ולא שלחתם נמחק אחרי ${LIMITS.unsentUploadHours} שעות. מחיקה ב-Formy אינה מחיקה של עותק אצל OpenAI.`,
  'הבקשות, התשובות והטופס שנוצר נשמרים בנפרד מהקבצים, ויכולים לכלול מידע שהועתק מהם. השיחה נשמרת גם בדפדפן שלכם, וסיסמה שכתבתם בה מוסתרת שם.',
  'Formy לא מוכרת את תוכן הטפסים והתשובות, ולא מאמנת מודלים על התשובות של מי שממלא. עדיף לצרף טופס ריק, ולא לצרף מידע על אנשים אחרים בלי הרשאה למסור אותו. מחיקה מוקדמת מבקשים בכתובת privacy@formy.co.il.',
])

export const NOT_SUPPORTED = Object.freeze([
  'הוא לא שולח בעצמו שום דבר לאף אחד: לא את הטופס, לא קישור אישי ולא הודעה במייל, ב-SMS או בוואטסאפ. קישור שהוא מכין מעתיקים ושולחים בעצמכם, ומייל שהוא מגדיר יוצא מהטופס רק כשמישהו ממלא אותו.',
  `הוא לא מחבר שירות שדורש כניסה לחשבון: Google Sheets, ‏Google Drive (מ-Lite), ‏Telegram (מ-${channelsPlan}) ו-Morning (מ-Basic) מחברים בעצמכם; Morning מתחבר באישור מייל מ-Morning.`,
  'הוא לא מגדיר תשלום בטופס (גבייה בתוך הטופס כבויה כרגע ב-Formy), לא משנה דומיין, ולא מוחק טופס או תגובה.',
  'הוא לא משנה את החשבון, את החיוב, את הצוות, את משך שמירת התשובות, קוד מותאם, CSS או מזהי אנליטיקה, ולא נוגע בטופס אחר.',
  `הוא לא מוסיף רשימת פריטים, ולא מפעיל הגדרה, שסביבת העבודה לא יכולה לשמור. רשימת פריטים זמינה מ-${groupsPlan}, ואת השדות שבתוך רשימה קיימת הוא לא משנה, רק את השם ואת טקסט העזרה שלה.`,
  'הוא לא שומר את העימוד, הלוגו או מיקום השדות של מסמך שהוא מעתיק ממנו שאלות, ולא מציב חתימה על ה-PDF המקורי.',
  'הוא לא כותב טופס באנגלית או בשפה אחרת: כל מה שהוא מוסיף לטופס, וגם התשובות שלו, בעברית.',
  'הוא לא עונה על שאלות משפטיות או של מס, ולא משווה את Formy לכלים אחרים.',
  'הוא לא זוכר שיחה של טופס אחר, ואחרי רענון של הדף אין ביטול להודעות קודמות.',
  'הוא לא זמין בלי כניסה לחשבון Formy.',
])

/**
 * Other tools, from their own documentation, read on 2026-10-17. The product
 * check of 2026-11-15 did not read them again, so they keep their own date.
 * Each row says only what the vendor's page states; "לא מתואר" means the
 * pages cited do not describe it, not that the tool lacks it.
 */
export const COMPARISON_READ_AT = '2026-10-17'
export const COMPARISON_READ_LABEL = '17 באוקטובר 2026'
export const COMPARISON_NOTE = `כל שורה אומרת רק מה שכתוב בתיעוד של הכלי עצמו, כפי שנקרא ב-${COMPARISON_READ_LABEL}. ״לא מתואר״ פירושו שהדפים שמצוטטים לא מתארים את זה, ולא בהכרח שהכלי לא יודע לעשות את זה.`

export const COMPARISON_ROWS = Object.freeze([
  {
    tool: 'Formy',
    edits: 'כן: שאלות, תנאים, שדות מחושבים, עיצוב והגדרות, שם הטופס והמיילים שהוא שולח',
    documents: `PDF, ‏Word, ‏Excel, ‏PowerPoint, טקסט וצילומים; ${ATTACHMENTS_PER_MESSAGE.free} עד ${ATTACHMENTS_PER_MESSAGE.pro} קבצים בהודעה, ${LIMITS.fileMb}MB לקובץ`,
    operations: 'פרסום, סגירה, סיסמה, סבב חתימות וחיבור לכתובת, כל אחד רק אחרי אישור בכרטיס. ביטול לכל הודעה',
    protect: `${L('editor.field_panel.ai_lock_label')}, לכל בלוק`,
    plans: `בכל המסלולים: ${quotaText('free')} בקשות בחודש ב-Free, מכסה גדולה יותר ב-Lite, ב-Basic וב-Pro, וללא מכסה חודשית ב-Unlimited`,
    hebrew: 'כותב בטופס עברית בלבד',
    training: 'הבקשות עוברות ל-OpenAI, שלפי מדיניות ה-API שלה לא מאמנת עליהן מודלים, אלא אם הלקוח בחר בזה',
    sources: [],
  },
  {
    tool: 'Jotform',
    edits: 'כן: לעדכן, לשנות שם, לשנות סוג, למחוק, לשכפל ולהזיז שדות, ולשנות פריסה, צבעים, רקע וערכת עיצוב',
    documents: 'צילומים, מסמכים וגיליונות, כדי ליצור טופס. סוגי קבצים ומגבלות לא מתוארים',
    operations: 'הפעלה וכיבוי של התראות מייל. בחיבור לאינטגרציה הוא פותח את המסך, ומשלימים בעצמכם. לפי Jotform, השינויים חלים ישירות על הטופס, עם תצוגה מקדימה',
    protect: 'לא מתואר',
    plans: 'לפי Jotform, השימוש ב-Jotform AI חינמי. מכסות לא מתוארות',
    hebrew: 'מבין כל שפה שכותבים בה. עברית לא מוזכרת',
    training: 'לפי מדיניות ה-AI של Jotform, מה שנכתב בשדות של טפסים שיוצרים עשוי לשמש לאימון ה-AI שלה',
    sources: [
      { label: 'Jotform AI FAQ', url: 'https://www.jotform.com/ai/faq/' },
      { label: 'Using existing assets in Jotform AI', url: 'https://www.jotform.com/help/how-to-use-your-existing-jotform-assets-in-jotform-ai/' },
      { label: 'Email notifications with Jotform AI', url: 'https://www.jotform.com/help/how-to-turn-on-and-off-email-notifications-with-jotform-ai/' },
      { label: 'Integrations with Jotform AI', url: 'https://www.jotform.com/help/how-to-set-up-an-integration-with-your-form-using-jotform-ai/' },
      { label: 'Jotform AI in your language', url: 'https://www.jotform.com/help/how-to-use-jotform-ai-in-a-language-of-your-choice/' },
      { label: 'Jotform AI policy', url: 'https://www.jotform.com/ai-policy/' },
    ],
  },
  {
    tool: 'Typeform',
    edits: 'כן: ליצור, לערוך, לסדר ולמחוק שאלות, הגדרות שאלה, הסתעפויות ומסכי סיום. לפי Typeform, עיצוב מותאם עוד לא נתמך',
    documents: 'PDF, ‏Word, ‏Excel, ‏PowerPoint, ‏CSV וקובצי טקסט; עד 3 קבצים בהודעה ו-20MB לקובץ, ובמסלול החינמי קובץ אחד בחודש',
    operations: 'גם אוטומציות. הגדרות ברמת הטופס לא מתוארות. מה שה-AI מציע חל רק אחרי Apply changes to form, ואפשר לשחזר הצעות קודמות',
    protect: 'לא מתואר',
    plans: 'גם במסלול החינמי. מכסת הודעות לא מתוארת',
    hebrew: 'לא מתואר',
    training: 'לפי Typeform, מידע של לקוחות לא משמש לאימון מודלים',
    sources: [
      { label: 'Use Typeform AI', url: 'https://help.typeform.com/hc/en-us/articles/42053773420948-Use-Typeform-AI' },
      { label: 'AI with Typeform FAQ', url: 'https://help.typeform.com/hc/en-us/articles/33777155298708-AI-with-Typeform-FAQ' },
      { label: 'Free plan', url: 'https://help.typeform.com/hc/en-us/articles/360032972852-Free-plan' },
    ],
  },
  {
    tool: 'Fillout',
    edits: 'כן: שדות, עמודים, טקסטים, לוגיקה, חישובים, פרמטרים בכתובת וערכת עיצוב',
    documents: 'PDF, כדי ליצור טופס',
    operations: 'לפי Fillout, תשלומים, חיבורים והגדרות ברמת הטופס עוד לא נתמכים. אישור לפני שינוי לא מתואר',
    protect: 'לא מתואר',
    plans: 'כל הודעה צורכת קרדיטים מהמכסה החודשית, המשותפת עם Zite. עד 4,000 תווים בהודעה',
    hebrew: 'לא מתואר',
    training: 'לא מתואר בדף שנקרא',
    sources: [
      { label: 'Build forms with Form Agent', url: 'https://www.fillout.com/help/form-agent' },
    ],
  },
  {
    tool: 'Tally',
    edits: 'כן: להוסיף ולהסיר שדות, לתרגם, תנאים, שדות מחושבים ועיצוב',
    documents: 'צילום מסך או PDF, כדי לבנות טופס מחדש',
    operations: 'לפי Tally, התראות מייל, הפניה, תאריכי פתיחה וסגירה ומגבלת תגובות, אבל לא חיבורים ולא פרסום. אישור לפני שינוי לא מתואר, ויש כפתור ביטול',
    protect: 'לא מתואר',
    plans: 'בכל המסלולים, כולל החינמי. מכסות לא מתוארות',
    hebrew: 'מבין בקשות בכל שפה. עברית לא מוזכרת',
    training: 'לפי Tally, הטפסים והתשובות לא משמשים לאימון מודלים',
    sources: [
      { label: 'Tally AI', url: 'https://tally.so/help/free-ai-form-builder' },
      { label: 'Best AI form builders (Tally)', url: 'https://tally.so/help/best-ai-form-builders' },
    ],
  },
  {
    tool: 'Google Forms',
    edits: 'לא: לפי Google, Help me create a form לא עורך טופס קיים, אלא מחליף אותו בטופס חדש. בטופס קיים אפשר להוסיף שאלות ש-Gemini מציע',
    documents: 'קבצים מ-Docs, ‏Sheets ו-Slides, ו-PDF, כדי ליצור טופס',
    operations: 'לא מתואר',
    protect: 'לא מתואר',
    plans: 'רק במסלולי Google Workspace או Google AI מתאימים',
    hebrew: 'עברית ברשימת השפות של Help me create a form',
    training: 'לפי Google, התוכן לא משמש לאימון מודלים מחוץ לדומיין של הארגון בלי הרשאה',
    sources: [
      { label: 'Create a form with Gemini', url: 'https://support.google.com/docs/answer/16346789?hl=en' },
      { label: 'Add questions with Gemini', url: 'https://support.google.com/docs/answer/16363314?hl=en' },
      { label: 'Supported languages', url: 'https://support.google.com/docs/answer/14925782?hl=en' },
      { label: 'Gemini in Forms in more languages', url: 'https://workspaceupdates.googleblog.com/2026/04/form-creation-with-gemini-and-more-now-available-in-more-languages.html' },
      { label: 'How Gemini protects your data', url: 'https://support.google.com/docs/answer/13952129?hl=en' },
    ],
  },
])

export const FAQ_ITEMS = Object.freeze([
  {
    question: 'אפשר לבקש מ-AI לערוך טופס שכבר יש לי, ולא רק ליצור טופס חדש?',
    answer: `כן. ב-Formy פותחים את הטופס בעורך, לוחצים ${L('editor.ai_chat.button')} וכותבים מה לשנות. העוזר מוסיף, מנסח מחדש, מזיז ומוחק שאלות ומשנה הגדרות בטופס הקיים, ומתחת לתשובה מופיע מה השתנה בפועל.`,
  },
  {
    question: 'אפשר לתת לעוזר מסמך, ואילו קבצים הוא קורא?',
    answer: `כן. מצרפים PDF, ‏Word, ‏Excel, ‏PowerPoint, קובץ טקסט או צילום, עד ${LIMITS.fileMb}MB לקובץ ובהודעה אחת עד ${ATTACHMENTS_PER_MESSAGE.free} קבצים ב-Free, ‏${ATTACHMENTS_PER_MESSAGE.lite} ב-Lite, ‏${ATTACHMENTS_PER_MESSAGE.basic} ב-Basic ו-${ATTACHMENTS_PER_MESSAGE.pro} ב-Pro וב-Unlimited, וכותבים מה לעשות איתו. כשמבקשים את השאלות שבו, הן נכנסות לטופס לפי הסדר במסמך, עד ${LIMITS.pagesPerRequest} עמודים בבקשה.`,
  },
  {
    question: 'העוזר משנה דברים בלי לשאול?',
    answer: `שינויים בשאלות ובהגדרות חלים מיד, ואפשר לבטל אותם מתחת לתשובה. פרסום, סגירה, סיסמה, סבב חתימות, חיבור לכתובת, מחיקת שאלה שכבר יש בה תשובות, מספר רץ אוטומטי (מ-${numberingPlan}) ושורות לרשימה של מילוי מרוכז (מ-${batchFillPlan}, לא בתקופת הניסיון) מחכים לאישור שלכם בכרטיס. כדי לראות כל שינוי מראש, מבקשים בהודעה שיתאר קודם מה ישנה.`,
  },
  {
    question: 'איך מונעים מהעוזר לשנות חלק מסוים בטופס?',
    answer: `בהגדרות הבלוק, בחלק ${L('editor.field_panel.ai_lock_title')}, מפעילים ${L('editor.field_panel.ai_lock_label')}. העוזר ממשיך לעבוד סביב הבלוק, אבל לא משנה, מזיז או מוחק אותו, ואתם עדיין יכולים לערוך אותו בעצמכם.`,
  },
  {
    question: 'כמה זה עולה?',
    answer: `העוזר כלול בכל המסלולים, וכל הודעה היא בקשת AI אחת מהמכסה החודשית: ${quotaLadder}. הודעה שלא שינתה כלום חוזרת למכסה עד ${LIMITS.emptyTurnRefunds} פעמים בחודש, והמכסה מתחדשת בתחילת החודש.`,
  },
  {
    question: 'העוזר עובד בעברית?',
    answer: 'כן. אפשר לכתוב לו בעברית או באנגלית, וכל מה שהוא כותב בטופס, וגם התשובות שלו, בעברית. שמות של מותגים, ראשי תיבות וכתובות נשארים כמו שהם.',
  },
  {
    question: 'אפשר לבטל שינוי שהעוזר עשה?',
    answer: `כן. ${L('editor.ai_chat.rollback')} שמתחת לתשובה מחזיר את הטופס למצב שלפני אותה הודעה, כל השינויים שלה יחד. אחרי רענון של הדף משחזרים גרסה קודמת מהיסטוריית הגרסאות (מ-${versionPlan}). מיילים, וסבב חתימות או חיבור שאישרתם, נשמרים מיד ולא מתבטלים כך, וגם מספר רץ שאישרתם בעוזר לא חוזר אחורה.`,
  },
  {
    question: 'העוזר שולח את הטופס או קישורים ללקוחות?',
    answer: `לא. הוא מכין קישור אישי, עד ${LIMITS.linksPerMessage} בהודעה, ואתם מעתיקים ושולחים אותו בעצמכם. הוא לא שולח בעצמו מייל, SMS או וואטסאפ לאף אחד.`,
  },
  {
    question: 'מה נשלח ל-OpenAI, וזה משמש לאימון?',
    answer: 'נשלחים ההודעה, השיחה הקודמת, הטופס כפי שהוא בעורך עם ההגדרות שלו, והקבצים שצירפתם. תשובות של ממלאים לא נשלחות. לפי מדיניות ה-API של OpenAI, הנתונים לא משמשים לאימון אלא אם הלקוח בחר בזה, ויומני ניטור נשמרים בדרך כלל עד 30 יום.',
  },
  {
    question: 'העוזר יכול להגדיר סבב חתימות?',
    answer: `כן. מתארים במשפט מי חותם, מאשר או מקבל עותק ובאיזה סדר, והוא מכין את הסבב בכרטיס. שום דבר לא נשמר עד ${L('editor.ai_chat.signing_round.confirm')}, והוא מוסיף רק כתובות שכתבתם או שכבר שמורות בטופס.`,
  },
  {
    question: 'העוזר יכול לחבר את הטופס ל-Make, ל-Zapier, ל-Slack או ל-Google Sheets?',
    answer: `ל-Make, ל-Zapier, ל-n8n ולכל Webhook, כן: מדביקים את הכתובת והוא מכין חיבור שנשמר אחרי ${L('editor.ai_chat.requests.confirm_connection')}. Slack ו-Discord כך ממסלול ${channelsPlan}. ‏Google Sheets, ‏Google Drive (מ-Lite), ‏Telegram (מ-${channelsPlan}) ו-Morning (מ-Basic) מחברים בעצמכם, כי הם דורשים כניסה לחשבון. Morning מתחבר באישור מייל מ-Morning.`,
  },
  {
    question: 'העוזר יכול לסגור טופס בתאריך או לשים עליו סיסמה?',
    answer: `כן, אחרי שאתם מאשרים בכרטיס. תאריכים לפי שעון ישראל, ותאריך בלי שעה נסגר ב-${LIMITS.dateOnlyClosesAt}. סיסמה נקבעת רק כמו שכתבתם אותה בהודעה, והעוזר אף פעם לא בוחר סיסמה בעצמו.`,
  },
  {
    question: 'מה ההבדל בין העוזר לבין יצירת טופס עם AI ולבין חיבור ChatGPT לטפסים?',
    answer: 'יצירה עם AI בונה טופס חדש מתיאור. העוזר בעורך משנה טופס שכבר קיים. חיבור ChatGPT או Claude דרך MCP נותן לעוזר חיצוני לקרוא את הטפסים והתגובות שלכם, ואם נתתם לו הרשאה, גם ליצור טיוטות של טפסים ולערוך אותן. טופס שכבר פורסם הוא לא עורך.',
  },
  {
    question: 'Google Forms עם Gemini יודע לערוך טופס קיים?',
    answer: `לפי דף העזרה של Google, כפי שנקרא ב-${COMPARISON_READ_LABEL}, האפשרות Help me create a form לא עורכת טופס קיים אלא מחליפה אותו בטופס חדש, ובטופס קיים Gemini יכול להוסיף שאלות שהוא מציע. היא דורשת מסלול Google Workspace או Google AI מתאים.`,
  },
  {
    question: 'מה עושים כשהעוזר לא מבין או טועה?',
    answer: `מבטלים את השינוי, וכותבים בהודעה אחת מה ציפיתם ומה קרה. תיוג השדה ב-@ מונע ניחוש. אם זה עדיין לא מסתדר, ${L('editor.ai_chat.support_hint')} פותח מייל לתמיכה עם שם הטופס והקישור, ואדם עונה.`,
  },
  {
    question: 'אפשר להשתמש בעוזר בטופס עם חתימה או חוזה?',
    answer: 'כן, והוא מכניס לטופס נוסח שהדבקתם מילה במילה כשכתבתם שזה הנוסח. הוא לא בודק אם הנוסח תקף משפטית. מומלץ לנעול את הסעיפים שעברו בדיקה לפני שעובדים עם העוזר על שאר הטופס.',
  },
])

export const RELATED_LINKS = Object.freeze([
  { to: '/features/ai-form-builder', label: 'יצירת טופס חדש מתיאור עם AI' },
  { to: '/features/paper-form-to-digital', label: 'מטופס נייר לטופס דיגיטלי' },
  { to: '/features/ai-assistants', label: 'חיבור ChatGPT ו-Claude לטפסים (MCP)' },
  { to: '/features/prefilled-links', label: 'קישור אישי עם מילוי מראש' },
  { to: '/features/send-for-signature', label: 'שליחת מסמך לחתימה וסבב חתימות' },
  { to: '/features/form-access-controls', label: 'סיסמה, סגירה בתאריך ומגבלת נרשמים' },
  { to: '/features/zapier-make-integration', label: 'חיבור טפסים ל-Make, ‏Zapier ו-n8n' },
  { to: '/features/email-notifications', label: 'התראות מייל על כל תגובה' },
  { to: '/features/privacy-compliance', label: 'פרטיות בטפסים' },
])
