/**
 * @fileoverview What the product can do, and where each of those things lives.
 *
 * This file exists because of a support conversation. Someone asked, four paid
 * messages running, where the identifier of a field is in the interface. Every
 * answer they got was confident and wrong, and the last message they sent was
 * simply true:
 *
 *   "עברתי על כל הגדרות השדה ואין בממשק Slug, Field ID, Key או Parameter."
 *
 * The capability existed. What did not exist was anywhere that recorded where
 * it lived — so nothing, human or otherwise, could answer without guessing.
 *
 * Prose can record that. What prose cannot do is notice when it stops being
 * true: a sentence naming a menu survives the rename of that menu completely
 * intact, and goes on confidently misdirecting people for as long as nobody
 * rereads it. Every location claim here is instead written as a reference the
 * build resolves — an i18n key, a component path, a route name — so a rename
 * fails the build rather than the customer.
 *
 * `scripts/build-capability-manifest.mjs` resolves these into
 * `api/resources/data/capability-manifest.json`, and the form assistant reads
 * that file on every turn (`App\Service\AI\FormChat\ProductKnowledge`). The
 * prompt keeps a short core of always-relevant answers — Make, prefill, the
 * signing API, the AI editor's own controls — and everything else the product
 * does lives here: the owner's message is matched against each entry's `asks`,
 * `summary` and `keywords`, the few closest entries are given to the model in
 * full, and the rest as a one-line index. So adding an entry with `knowledge`
 * teaches the assistant something, and every label it may quote is resolved
 * at build time — `npm run capabilities:check` fails when one stops existing.
 *
 * Each entry:
 *   id          stable, referenced from docs and from the assistant's answers
 *   area        the part of the product, for grouping
 *   summary     one sentence, en + he, in the words a customer would use
 *   asks        real phrasings of the question this answers, both languages,
 *               used for lookup — Hebrew first, because that is what was asked
 *   keywords    extra lookup words (he/en): product names, synonyms, slang
 *   knowledge   what the assistant answers from, in English like the prompt.
 *               UI labels are written only as tokens the build resolves:
 *               `{label:i18n.key}` for a translated label, and
 *               `{ui:path/to/file.vue|טקסט}` for one written into a component.
 *               A quoted Hebrew string typed by hand, or any web address, fails
 *               the build: the first is a label nobody checked, the second a
 *               page that may not exist.
 *   gates       conditions the capability needs, in order: a plan `feature`
 *               or a plan `limit` that must be above zero (both from
 *               api/config/plans.php), or a `deployment` switch (see
 *               DEPLOYMENT_SWITCHES). The first closed gate replaces the whole
 *               knowledge with its `closed` text, so an owner whose plan lacks
 *               something is told that rather than sent to an upgrade notice.
 *   extras      paragraphs that depend on one gate: `open` when it holds,
 *               `closed` when it does not
 *   location    where it is, expressed only as things the build can resolve
 *   docs        the page that explains it, verified to exist
 *   api         a Laravel route name, verified to be registered
 *   see         related capability ids, verified to exist here
 *
 * An entry without `knowledge` is one the prompt's core already answers; it
 * stays here as the checked record of where it lives, and is not retrieved.
 */

import { knowledgeCapabilities } from './capability-knowledge/index.js'

/**
 * Deployment switches a gate may name. Each is resolved on the API by
 * `ProductAvailability`, from the same configuration the feature itself reads,
 * and a test there fails if this list names one it cannot resolve.
 *
 *   pdf             response PDFs are produced on this installation
 *   input_masks     input masks are switched on
 *   sms, whatsapp   a phone message can actually be delivered for this workspace
 *   google_sheets   Google sign-in is configured, so Sheets can connect
 *   google_drive    the Drive integration is switched on and Google is configured
 *   zapier          the Zapier card is switched on
 *   telegram        a Telegram bot is configured
 *   morning         Morning is available to this workspace (switch and pilot list)
 *   custom_domains  custom domains are switched on
 *   mcp             AI-assistant connections (MCP) are switched on
 *   computed_fields calculated fields are evaluated and stored (FORMY_COMPUTED_FIELDS)
 */
export const DEPLOYMENT_SWITCHES = [
  'pdf',
  'input_masks',
  'sms',
  'whatsapp',
  'google_sheets',
  'google_drive',
  'zapier',
  'telegram',
  'morning',
  'custom_domains',
  'mcp',
  'computed_fields',
]

/**
 * `docs` slugs are paths inside this repository, **not** links a customer can
 * open. `docs/` is developer documentation — its own `docs.json` calls it
 * "Formy Technical Docs" — and nothing publishes it: there is no deploy
 * workflow for it, `docs.formy.co.il` does not resolve, and
 * `formy.co.il/docs/...` answers 404.
 *
 * That matters here because this file feeds an assistant, and an assistant
 * handed a slug will happily prefix a host onto it and offer the result as
 * help. It would be the third time in this codebase that we sent someone to a
 * URL that does not exist. So: cite the *product* — the screen, the tab, the
 * label — which is reachable, and leave these slugs for the people reading the
 * repository. `capability-manifest.test.ts` holds that line.
 *
 * If the docs are ever published, this comment and that test are the two
 * places that have to change, and a customer-facing `url` belongs next to
 * `docs` rather than being assembled by whoever is consuming the manifest.
 */

/**
 * `location.labelKeys` are i18n paths. The manifest carries their resolved
 * Hebrew and English strings, so an answer can quote the label the customer is
 * actually looking at rather than a translation of it.
 *
 * `location.files` are repo-relative paths. They are not shown to anyone; they
 * are the tripwire. If the component that renders a capability — or the prompt
 * that implements it — moves or goes away, the entry describing it stops
 * building.
 */
export const capabilities = [
  {
    id: 'running-numbers',
    area: 'form-editor',
    summary: {
      en: 'A text field can issue an automatic running number for each new response, with an optional prefix and zero padding.',
      he: 'שדה טקסט יכול לתת לכל תגובה חדשה מספר רץ אוטומטי, עם קידומת וריפוד באפסים לפי הצורך.',
    },
    asks: {
      he: [
        'איך ממשיכים מספור מפנקס קבלות קיים',
        'אפשר שהמספר יתחיל מ-1044',
        'איך עושים מספר רץ אוטומטי',
        'אני צריך קבלות 2028-0001',
      ],
      en: [
        'how do I continue numbering from an existing receipt book',
        'can the number start from 1044',
        'how do I add an automatic running number',
        'I need receipts like 2028-0001',
      ],
    },
    keywords: {
      he: ['מספר רץ', 'מספור קבלות', 'קידומת', 'המספר הבא', 'מינימום ספרות'],
      en: ['running number', 'receipt numbering', 'prefix', 'next number', 'minimum digits', 'auto number'],
    },
    knowledge: 'In a text field\'s settings, under {label:editor.field_options.group_advanced}, turn on {label:editor.field_options.generates_auto_increment_id}. The field is hidden from respondents and every new completed response gets the next number; a value sent by a respondent is ignored, and numbers already issued never change. All running-number fields of a form share one counter and get the same number in each response. '
      + 'Below the switch, {label:editor.field_options.auto_number.title} sets {label:editor.field_options.auto_number.next_label} (for example 1044, to continue a paper receipt book), {label:editor.field_options.auto_number.prefix_label} and {label:editor.field_options.auto_number.digits_label}: prefix 2027- with 4 digits turns 44 into 2027-0044. The panel previews the value the next response will get and applies everything at once with {label:editor.field_options.auto_number.save}; a change applies from the next response. A number another response already holds is refused, and the panel offers the next free one. '
      + 'For a new yearly series, {label:editor.field_options.auto_number.new_series} sets a new prefix and next number 1 together. A duplicated form, or a form made from a template, keeps the prefix and padding and starts again at 1. On a form that has not been saved yet, the numbering applies when it is first saved. '
      + 'The number prints on each response\'s PDF even though the field is hidden in the form, with no extra setting; to keep it off the PDF, set the field\'s {label:editor.field_options.pdf_display.title} to {label:editor.field_options.pdf_display.mode_web_only}.',
    gates: [
      {
        feature: 'generated_ids',
        closed: 'Automatic running numbers require a plan that includes generated IDs. On the current plan the assistant should say the plan does not include {label:editor.field_options.generates_auto_increment_id} instead of describing the setup.',
      },
    ],
    location: {
      labelKeys: [
        'editor.field_options.generates_auto_increment_id',
        'editor.field_options.auto_number.title',
        'editor.field_options.auto_number.next_label',
        'editor.field_options.auto_number.prefix_label',
        'editor.field_options.auto_number.digits_label',
      ],
      files: [
        'client/components/open/forms/fields/components/AutoNumberOptions.vue',
        'api/app/Service/Forms/AutoNumber/FormAutoNumbering.php',
        'client/lib/forms/pdf/PdfDocumentModel.js',
      ],
    },
    docs: 'features/running-numbers',
    see: ['field-id'],
  },
  {
    id: 'summary-totals',
    area: 'responses',
    summary: {
      en: 'The Summary tab shows totals, averages, min/max and breakdowns for numeric response fields, respecting the selected date range.',
      he: 'לשונית הסיכום מציגה סכומים, ממוצע, מינימום/מקסימום ופילוחים לשדות מספריים לפי טווח התאריכים שנבחר.',
    },
    asks: {
      he: [
        'איך רואים כמה כסף נכנס לפי דירה',
        'יש סכום לעמודה בסיכום',
        'איפה רואים סך הכול תגובות לפי חודש',
        'איך עושים פילוח לפי חודש התגובה',
      ],
      en: [
        'how do I see income per apartment',
        'is there a column total in the summary',
        'where do I see totals by month',
        'how do I break down responses by response month',
      ],
    },
    keywords: {
      he: ['סיכום', 'סה״כ', 'פילוח לפי', 'חודש התגובה', 'ממוצע', 'הכנסות'],
      en: ['summary', 'total', 'breakdown', 'response month', 'average', 'income'],
    },
    knowledge: 'Open the form\'s {label:forms.show.nav.summary} tab. A number field or a numeric calculated field leads with {label:forms.stats.summary.sum}, then average, minimum, maximum and the number of answers; a calculated field that measures time leads with {label:forms.stats.summary.total_time}; a scale or slider leads with its average and has no total. '
      + 'The date range at the top decides which responses count, by the day in the viewer\'s own time zone (Israel time for owners in Israel), and the status filter decides whether partial responses count. Under each number card, {label:forms.stats.summary.breakdown_label} splits the total by {label:forms.stats.summary.breakdown_month}, a choice question, a checkbox, a short text answer such as an apartment number, a number field, or a date field by month, ranked with the rest folded into one row and answers without a value in their own row. The card remembers the last split in the browser. '
      + 'The summary reads at most the latest 10,000 responses in the range and says so when it is capped. It is on every plan. The assistant cannot see responses: it explains where the totals are and never states an amount, a count or a total itself.',
    location: {
      labelKeys: [
        'forms.show.nav.summary',
        'forms.stats.summary.sum',
        'forms.stats.summary.total_time',
        'forms.stats.summary.breakdown_label',
        'forms.stats.summary.breakdown_month',
      ],
      files: [
        'client/components/open/forms/components/FormSummary.vue',
        'client/components/open/forms/components/summary/NumericBreakdown.vue',
        'client/composables/query/forms/useFormSummary.js',
      ],
    },
    docs: 'features/response-summary',
    see: ['calculated-fields'],
  },
  {
    id: 'field-id',
    area: 'form-editor',
    summary: {
      en: "Every answerable field has an id. It is the parameter name for URL prefill and the key every API and automation tool refers to the field by.",
      he: 'לכל שדה שניתן למילוי יש מזהה. זה שם הפרמטר למילוי מראש דרך כתובת URL, וגם המפתח שכל כלי API ואוטומציה מזהה בו את השדה.',
    },
    asks: {
      he: [
        'איפה מוצאים את מזהה השדה',
        'אין בממשק Slug או Field ID',
        'מה שם הפרמטר של השדה',
        'איך משיגים את המזהים של השדות',
      ],
      en: [
        'where is the field id',
        'there is no slug or field id in the settings',
        'what is the parameter name for a field',
        'how do I get field identifiers',
      ],
    },
    location: {
      // Two places, deliberately. One field at a time while editing it, and
      // every field at once for someone wiring up an external system — which
      // is the shape the question is nearly always asked in.
      labelKeys: [
        'editor.field_panel.field_identifier_integrations',
        'editor.field_panel.field_identifier_help',
        'forms.automation.title',
        'forms.automation.column_id',
      ],
      files: [
        'client/components/open/forms/fields/components/FieldOptions.vue',
        'client/components/pages/forms/show/FormAutomationReference.vue',
        'client/pages/forms/[slug]/show/integrations/index.vue',
      ],
    },
    docs: 'features/prefill-and-field-ids',
    see: ['url-prefill', 'signing-request-api'],
  },
  {
    id: 'url-prefill',
    area: 'form-editor',
    summary: {
      en: 'Open a form with values already in it by adding the field id as a query parameter to the form URL.',
      he: 'אפשר לפתוח טופס כשהערכים כבר בתוכו, על ידי הוספת מזהה השדה כפרמטר לכתובת הטופס.',
    },
    asks: {
      he: [
        'איך בונים קישור עם ערכים ממולאים מראש',
        'איך שולחים ללקוח טופס שכבר ממולא',
        'איך Make מעביר ערכים לשדות של הטופס',
        'האם יש prefill דרך URL',
      ],
      en: [
        'how do I build a prefill link',
        'how do I send a customer a form that is already filled in',
        'how does Make pass values into form fields',
        'is there URL prefill',
      ],
    },
    location: {
      labelKeys: [
        'forms.share.url_prefill.cta',
        'forms.share.url_prefill.title',
        'forms.automation.prefill_title',
        'forms.automation.prefill_description',
        'forms.automation.copy_url',
      ],
      files: [
        'client/components/pages/forms/show/UrlFormPrefill.vue',
        'client/components/pages/forms/show/FormAutomationReference.vue',
        'client/lib/forms/composables/useFormInitialization.js',
      ],
    },
    docs: 'features/prefill-and-field-ids',
    see: ['field-id', 'read-only-prefill', 'per-recipient-values', 'signing-request-api', 'ai-prefill-link'],
  },
  {
    id: 'read-only-prefill',
    area: 'form-editor',
    summary: {
      en: 'A field that is prefilled and disabled shows its value, keeps it in the submission, and cannot be edited by the person signing.',
      he: 'שדה שממולא מראש ומוגדר כמושבת מציג את הערך, שומר אותו בשליחה, והחותם אינו יכול לשנות אותו.',
    },
    asks: {
      he: [
        'איך הלקוח יראה את הערך אבל לא יוכל לערוך אותו',
        'איך מגדירים שדה לקריאה בלבד',
        'שדה מושבת עם ערך ממולא מראש',
      ],
      en: [
        'how do I show a value the customer cannot edit',
        'how do I make a field read only',
        'disabled field with a prefilled value',
      ],
    },
    location: {
      labelKeys: [
        'editor.field_options.prefill',
        'editor.field_state.disabled',
        'editor.field_state.disabled_tooltip',
      ],
      files: [
        'client/components/open/forms/fields/components/FieldOptions.vue',
        'client/components/open/forms/fields/components/HiddenRequiredDisabled.vue',
      ],
    },
    docs: 'features/prefill-and-field-ids',
    see: ['url-prefill'],
  },
  {
    // The question is real and was asked in the incident; the answer is not
    // bulk send. Bulk send varies the recipient, not the values — the backend
    // can carry per-recipient prefill but nothing in the interface sets it, so
    // pointing someone at bulk send for this sends them looking for a control
    // that is not there. That is the exact failure this file exists to stop.
    id: 'per-recipient-values',
    area: 'api',
    summary: {
      en: 'A column in the bulk send list headed with a field name fills that field on that recipient\'s own copy; an automation does the same one signing request at a time.',
      he: 'עמודה ברשימת הנמענים שכותרתה שם של שדה ממלאת את השדה בטופס של אותו נמען; אוטומציה עושה את אותו הדבר בבקשת חתימה אחת לכל נמען.',
    },
    asks: {
      he: [
        'איך שולחים לכל לקוח ערכים שונים',
        'לקוח א יקבל חבילה 1 ולקוח ב יקבל חבילה 2',
        'מילוי מראש שונה לכל נמען',
        'Make ישלח לכל לקוח ערכים שונים',
      ],
      en: [
        'how do I send different values to each customer',
        'per recipient prefill',
        'client A gets package 1 and client B gets package 2',
        'Make should send different values to each client',
      ],
    },
    location: {
      labelKeys: ['forms.automation.api_title', 'bulk_send.mode.fill', 'bulk_send.import.download_template'],
      files: [
        'client/components/pages/forms/show/FormAutomationReference.vue',
        'client/components/bulk-send/BulkSendImportPanel.vue',
        'client/lib/bulk-send/recipients.js',
      ],
    },
    api: 'forms.signing-requests.store',
    docs: 'features/prefill-and-field-ids',
    see: ['signing-request-api', 'url-prefill', 'field-id'],
  },
  {
    id: 'signing-request-api',
    area: 'api',
    summary: {
      en: 'One API call sends an already-filled document out for signature, so the recipient only reads, approves and signs.',
      he: 'קריאת API אחת שולחת מסמך ממולא לחתימה, כך שהנמען רק קורא, מאשר וחותם.',
    },
    asks: {
      he: [
        'האם יש API ליצירת בקשת חתימה עם ערכים ממולאים',
        'איך שולחים מסמך ממולא לחתימה דרך API',
        'endpoint ליצירת submission עם ערכים מראש',
      ],
      en: [
        'is there an API to create a signing request with prefilled values',
        'how do I send a filled document for signature from an API',
        'endpoint to create a prefilled submission',
      ],
    },
    location: {
      labelKeys: ['forms.automation.api_title', 'forms.automation.api_description', 'forms.automation.token_link'],
      files: ['client/components/pages/forms/show/FormAutomationReference.vue'],
    },
    api: 'forms.signing-requests.store',
    docs: 'api-reference/signing/create-signing-request',
    see: ['url-prefill', 'field-id'],
  },
  {
    id: 'ai-block-lock',
    area: 'ai-editor',
    summary: {
      en: 'A block can be locked so the AI assistant will not edit, move or delete it while it works on the rest of the form.',
      he: 'אפשר לנעול בלוק כך שעוזר ה-AI לא יערוך, יזיז או ימחק אותו בזמן שהוא עובד על שאר הטופס.',
    },
    asks: {
      he: [
        'איך מונעים מה-AI לשנות את תנאי השירות',
        'איך נועלים בלוק מפני שינויי AI',
        'ה-AI מחק לי את הטקסט המשפטי',
      ],
      en: [
        'how do I stop the AI changing my terms of service',
        'how do I lock a block against AI edits',
        'the AI deleted my legal text',
      ],
    },
    location: {
      labelKeys: [
        'editor.field_panel.ai_lock_title',
        'editor.field_panel.ai_lock_label',
        'editor.field_panel.ai_lock_toggle_help',
      ],
      files: [
        'client/components/open/forms/fields/components/FieldOptions.vue',
        'client/components/open/forms/fields/components/BlockOptions.vue',
      ],
    },
    docs: 'features/ai-form-editor',
    see: ['ai-approval'],
  },
  {
    id: 'ai-tag-fields',
    area: 'ai-editor',
    summary: {
      en: 'Typing "@" in the AI chat lists the blocks in the form, so a request can name exactly which one it means instead of leaving the assistant to guess. A tag written into the message is drawn as a tag, so it is clear at a glance which words the assistant will read as a field.',
      he: 'הקלדת "@" בצ׳אט של ה-AI פותחת רשימה של הבלוקים בטופס, כך שאפשר לציין בדיוק לאיזה בלוק הבקשה מתייחסת במקום להשאיר את העוזר לנחש. תיוג שנכתב בהודעה מסומן בתיבה, כך שרואים מיד אילו מילים ייקראו כשדה.',
    },
    asks: {
      he: [
        'איך אומרים ל-AI על איזה שדה מדובר',
        'ה-AI שינה את השדה הלא נכון',
        'איך מתייחסים לשדה מסוים בצ׳אט',
        'איך מתייגים בלוק בצ׳אט של ה-AI',
        'איך מסירים תיוג מההודעה',
      ],
      en: [
        'how do I tell the AI which field I mean',
        'the AI changed the wrong field',
        'how do I refer to a specific field in the chat',
        'how do I tag a block in the AI chat',
        'how do I remove a tag from the message',
      ],
    },
    location: {
      labelKeys: [
        'editor.ai_chat.mention_button',
        'editor.ai_chat.mention_list_label',
        'editor.ai_chat.tagged_label',
      ],
      files: [
        'client/components/open/forms/components/form-components/AiFormChatModal.vue',
        'client/lib/forms/ai-chat-highlight.js',
        'client/lib/forms/field-mentions.js',
      ],
    },
    docs: 'features/ai-form-editor',
    see: ['ai-block-lock', 'ai-approval'],
  },
  {
    id: 'ai-contact-support',
    area: 'ai-editor',
    summary: {
      en: 'When the assistant cannot help, a link under the message box opens a mail to support with the form name and link already filled in, so a person can pick the question up.',
      he: 'כשהעוזר לא מצליח לעזור, קישור מתחת לתיבת ההודעה פותח מייל לתמיכה עם שם הטופס והקישור אליו כבר ממולאים, כדי שאדם יוכל להמשיך מכאן.',
    },
    asks: {
      he: [
        'ה-AI לא מצליח לעשות מה שביקשתי',
        'איך מדברים עם בן אדם',
        'איך פונים לתמיכה',
        'ה-AI עונה לי תשובות לא נכונות',
        'למי פונים כשהעוזר לא עוזר',
      ],
      en: [
        'the AI cannot do what I asked',
        'how do I talk to a human',
        'how do I contact support',
        'the AI keeps giving me wrong answers',
        'who do I ask when the assistant cannot help',
      ],
    },
    location: {
      labelKeys: ['editor.ai_chat.support_hint'],
      files: [
        'client/components/open/forms/components/form-components/AiFormChatModal.vue',
      ],
    },
    docs: 'features/ai-form-editor',
    see: ['ai-approval'],
  },
  {
    id: 'ai-chat-upload-document',
    area: 'ai-editor',
    summary: {
      en: 'Scanned forms, photos and PDFs can be dropped onto the AI chat, pasted into the message box or attached with the paperclip — several at once, up to your plan\'s limit. They are sent with the message and read as part of it, so no separate step is needed, and a message can be files alone.',
      he: 'אפשר לגרור טפסים סרוקים, תמונות ו-PDF לתוך הצ׳אט של ה-AI, להדביק אותם בתיבת ההודעה או לצרף אותם עם המהדק — כמה קבצים יחד, עד המגבלה של המסלול שלכם. הם נשלחים יחד עם ההודעה ונקראים כחלק ממנה, בלי שלב נפרד, ואפשר לשלוח הודעה שכולה קבצים.',
    },
    asks: {
      he: [
        'איך מעלים טופס סרוק לצ׳אט של ה-AI',
        'איך מוסיפים שדות מתוך PDF',
        'אפשר לצרף כמה קבצים להודעה אחת',
        'כמה קבצים מותר לצרף',
        'אפשר לצלם טופס ולהוסיף ממנו שדות',
      ],
      en: [
        'how do I upload a scanned form to the AI chat',
        'how do I add fields from a PDF',
        'can I attach several files to one message',
        'how many files can I attach',
        'can I photograph a form and add its fields',
      ],
    },
    location: {
      labelKeys: [
        'editor.ai_chat.document.attach',
        'editor.ai_chat.document.drop_title',
      ],
      files: [
        'client/components/open/forms/components/form-components/AiFormChatModal.vue',
        'client/components/pages/forms/create/AiAttachmentTray.vue',
        'client/composables/forms/useAiAttachments.js',
      ],
    },
    docs: 'features/ai-form-editor',
    see: ['ai-tag-fields', 'ai-approval'],
  },
  {
    id: 'ai-rename-form',
    area: 'ai-editor',
    summary: {
      en: "The assistant can rename the form itself. The new name is applied straight away and the turn's undo puts the old one back.",
      he: 'העוזר יכול לשנות את שם הטופס עצמו. השם החדש מוחל מיד, וביטול הפעולה מחזיר את הקודם.',
    },
    asks: {
      he: [
        'שנה את שם הטופס',
        'איך משנים את שם הטופס',
        'תקרא לטופס הזה אחרת',
      ],
      en: [
        'rename the form',
        'how do I change the form name',
        'call this form something else',
      ],
    },
    location: {
      // The receipt line is the only visible trace of a rename inside the
      // conversation, so it is what pins this claim to something rendered.
      labelKeys: ['editor.ai_chat.changes.renamed'],
      files: [
        'api/app/Service/AI/FormChat/FormChatEditor.php',
        'client/components/open/forms/components/form-components/AiFormChatModal.vue',
      ],
    },
    docs: 'features/ai-form-editor',
    see: ['ai-approval'],
  },
  {
    id: 'ai-approval',
    area: 'ai-editor',
    summary: {
      en: 'Asking the assistant to describe a change before making it is honoured: it explains what it would do and waits for an answer.',
      he: 'בקשה מהעוזר לתאר שינוי לפני שהוא מבצע אותו מכובדת: הוא מסביר מה בכוונתו לעשות וממתין לתשובה.',
    },
    asks: {
      he: [
        'ביקשתי אישור לפני השינוי והוא שינה בכל זאת',
        'איך גורמים ל-AI לשאול לפני שהוא משנה',
        'לפני ביצוע השינוי כתוב לי מה אתה עומד לשנות',
      ],
      en: [
        'I asked it to confirm first and it changed anyway',
        'how do I make the AI ask before it changes something',
        'tell me what you are about to change before you change it',
      ],
    },
    location: {
      // The visible half of this is the confirmation the editor puts up before
      // a destructive change. The rest is conversational, and lives in the
      // prompt — which is listed so that rewriting it without rereading this
      // entry is not something anyone can do quietly.
      labelKeys: [
        'editor.ai_chat.confirm.accept',
        'editor.ai_chat.confirm.decline',
        'editor.ai_chat.confirm.applied',
        'editor.ai_chat.confirm.declined',
      ],
      files: [
        'client/components/open/forms/components/form-components/AiFormChatModal.vue',
        'api/app/Service/AI/Prompts/Form/FormChatEditPrompt.php',
      ],
    },
    docs: 'features/ai-form-editor',
    see: ['ai-block-lock'],
  },
  {
    // The workflow support used to walk owners through by hand — share tab,
    // fill only this client's fields, copy, send — done by the assistant. It
    // prepares the link; it never sends it, and the card says so.
    id: 'ai-prefill-link',
    area: 'ai-editor',
    summary: {
      en: 'Name a client and their values in the AI chat, and the assistant prepares that client\'s personal prefilled link to copy and send, and can lock those fields so the client cannot change them in the form.',
      he: 'כותבים בצ׳אט של ה-AI שם של לקוח והערכים שלו, והעוזר מכין את הקישור האישי שלו עם הערכים כבר בפנים, להעתקה ולשליחה, ויכול גם לנעול את השדות האלה כך שהלקוח לא יוכל לשנות אותם בטופס.',
    },
    asks: {
      he: [
        'יש לי טופס של קליטת לקוחות ויש שדות שאני צריך לשנות לפני שליחה לכל לקוח',
        'תכין לי קישור לדנה כהן עם חבילה 2 ומחיר 13,000',
        'איך שולחים לכל לקוח את הטופס עם ערכים אחרים',
        'שהלקוח לא יוכל לשנות את המחיר',
      ],
      en: [
        'some fields change for every client before I send the form',
        'make me a link for a client with their package and price',
        'how do I send each client the form with their own values',
        'the client must not be able to change the price',
      ],
    },
    location: {
      labelKeys: [
        'editor.ai_chat.prefill_links.send_yourself',
        'editor.ai_chat.prefill_links.copy',
        'editor.ai_chat.prefill_links.open',
        'editor.ai_chat.prefill_links.locked',
      ],
      files: [
        'client/components/open/forms/components/form-components/AiChatPrefillLinkCard.vue',
        'api/app/Service/AI/FormChat/FormChatPrefillLinks.php',
        'api/app/Service/Forms/PrefillLinkValue.php',
        'api/app/Service/AI/Prompts/Form/FormChatEditPrompt.php',
      ],
    },
    docs: 'features/prefill-and-field-ids',
    see: ['url-prefill', 'read-only-prefill', 'per-recipient-values', 'signing-request-api'],
  },
  {
    // "After the client signs, I sign too" in one sentence, instead of a
    // settings tab, a section and a builder. The assistant prepares the
    // round; only the owner's confirmation in the card saves it.
    id: 'ai-signing-round',
    area: 'ai-editor',
    summary: {
      en: 'Describe the signing round in the AI chat — who signs, approves or gets a copy after the respondent, in order — and the assistant prepares it for you to confirm in a card; nothing is saved before you do.',
      he: 'מתארים בצ׳אט של ה-AI את סבב החתימות — מי חותם, מאשר או מקבל עותק אחרי משיב הטופס, ובאיזה סדר — והעוזר מכין אותו לאישורכם בכרטיס; שום דבר לא נשמר לפני שאתם מאשרים.',
    },
    asks: {
      he: [
        'אחרי שהלקוח חותם גם אני רוצה לחתום',
        'תוסיף שהמשרד יקבל עותק של כל מסמך חתום',
        'שהמנהל הישיר יאשר אחרי הלקוח לפי המייל שהוא ממלא',
        'במקום דנה, יוסי יאשר מעכשיו',
      ],
      en: [
        'after the client signs I want to sign too',
        'send a copy of every signed document to the office',
        'the client\'s manager approves after them, by the email they enter',
        'Yossi approves from now on instead of Dana',
      ],
    },
    location: {
      labelKeys: [
        'editor.ai_chat.signing_round.title',
        'editor.ai_chat.signing_round.confirm',
        'editor.ai_chat.signing_round.applied',
        'editor.signing.title',
      ],
      files: [
        'client/components/open/forms/components/form-components/AiChatSigningRoundCard.vue',
        'api/app/Service/AI/FormChat/FormChatSigningRound.php',
        'api/app/Service/AI/Prompts/Form/FormChatEditPrompt.php',
      ],
    },
    docs: 'features/ai-form-editor',
    see: ['signing-flow', 'ai-approval'],
  },
  {
    // The owner already has the address; what they lack is the tab, the card
    // and the field. The assistant prepares the connection from the address
    // they pasted, and only their confirmation saves it.
    id: 'ai-connect-integration',
    area: 'ai-editor',
    summary: {
      en: 'Paste a Make, Zapier, n8n or other webhook address — or a Slack or Discord one, on a plan with them — in the AI chat, and the assistant prepares the connection for you to confirm; nothing is connected before you do.',
      he: 'מדביקים בצ׳אט של ה-AI כתובת של Make, ‏Zapier, ‏n8n או Webhook אחר — או של Slack או Discord, במסלול שכולל אותם — והעוזר מכין את החיבור לאישורכם; שום דבר לא מחובר לפני שאתם מאשרים.',
    },
    asks: {
      he: [
        'תחבר את הטופס ל-Make, זו הכתובת',
        'שכל תגובה תגיע לערוץ שלנו בסלאק',
        'יש לי כתובת Webhook, תחבר אליה את הטופס',
      ],
      en: [
        'connect the form to Make, here is the address',
        'send every response to our Slack channel',
        'I have a webhook address, connect the form to it',
      ],
    },
    location: {
      labelKeys: [
        'editor.ai_chat.requests.confirm_connection',
        'editor.ai_chat.requests.applied_connection',
        'forms.show.nav.integrations',
      ],
      files: [
        'client/components/open/forms/components/form-components/AiChatRequestCard.vue',
        'api/app/Service/AI/FormChat/FormChatConnections.php',
        'api/app/Service/AI/Prompts/Form/FormChatEditPrompt.php',
      ],
    },
    docs: 'features/ai-form-editor',
    see: ['ai-approval'],
  },
  {
    // Publishing, unpublishing, closing on a date and the password, from a
    // sentence — and none of them on the assistant's word.
    id: 'ai-form-lifecycle',
    area: 'ai-editor',
    summary: {
      en: 'Ask the AI chat to publish or unpublish the form, close it now or on a date, or set or remove a password you typed, and it prepares the change for you to confirm; publishing then runs the editor\'s own publish button.',
      he: 'מבקשים בצ׳אט של ה-AI לפרסם את הטופס או להוריד אותו מפרסום, לסגור אותו עכשיו או בתאריך, או להוסיף או להסיר סיסמה שכתבתם, והעוזר מכין את השינוי לאישורכם; הפרסום עצמו עובר דרך כפתור הפרסום של העורך.',
    },
    asks: {
      he: [
        'תוריד את הטופס מפרסום',
        'שההרשמה תיסגר ב-1 בדצמבר בשעה 18:00',
        'תשים לטופס סיסמה',
        'תפרסם את הטופס',
      ],
      en: [
        'unpublish the form',
        'close registration on December 1st at 6pm',
        'put a password on the form',
        'publish the form',
      ],
    },
    location: {
      labelKeys: [
        'editor.ai_chat.requests.lifecycle_title',
        'editor.ai_chat.requests.confirm_lifecycle',
        'editor.save.publish_form',
      ],
      files: [
        'client/components/open/forms/components/form-components/AiChatRequestCard.vue',
        'api/app/Service/AI/FormChat/FormChatLifecycle.php',
        'api/app/Service/AI/Prompts/Form/FormChatEditPrompt.php',
      ],
    },
    docs: 'features/ai-form-editor',
    see: ['ai-approval'],
  },
  {
    // Conditional logic ships on every plan and every page about building a
    // form leans on it, but had no entry (SEO plan item #1's truth audit,
    // 2026-10-16), so the assistant answered it from general knowledge. The
    // facts are the rule editor's (FormBlockLogicEditor) and the server's:
    // SubmissionAnswerValidator re-evaluates every rule on submit, and
    // StoreFormSubmissionJob drops the answers LogicHiddenAnswers names.
    id: 'conditional-logic',
    area: 'form-editor',
    summary: {
      en: 'A rule on a field shows, hides, requires, disables or fills it according to answers already given, and a rule on a page break skips to a later page. Rules run while the form is filled in and again on the server when it is sent.',
      he: 'כלל על שדה מציג, מסתיר, הופך לחובה, משבית או ממלא אותו לפי תשובות שכבר ניתנו, וכלל על מעבר עמוד מדלג לעמוד מאוחר יותר. הכללים פועלים בזמן המילוי ושוב בשרת כשהטופס נשלח.',
    },
    asks: {
      he: [
        'איך מציגים שאלה רק אם ענו כן',
        'איך מסתירים שדה לפי תשובה קודמת',
        'איך הופכים שדה לחובה רק במקרה מסוים',
        'איך מדלגים לעמוד אחר לפי תשובה',
        'איך ממלאים שדה אוטומטית לפי תשובה אחרת',
        'יש בטופס לוגיקה מותנית',
      ],
      en: [
        'how do I show a question only when the answer is yes',
        'how do I hide a field based on an earlier answer',
        'how do I make a field required only in some cases',
        'how do I skip to another page based on an answer',
        'how do I fill a field automatically from another answer',
        'does the form support conditional logic',
      ],
    },
    keywords: {
      he: ['לוגיקה מותנית', 'לוגיקה', 'תנאי', 'תנאים', 'הצגה', 'הסתרה', 'דילוג', 'הסתעפות', 'שאלת המשך'],
      en: ['conditional logic', 'logic', 'condition', 'show hide', 'skip logic', 'branching', 'follow-up question'],
    },
    knowledge:
      'Every field has at most one rule, opened from its settings under {label:editor.field_panel.advanced_logic}. A rule is {label:editor.logic.when_true}, then {label:editor.logic.then} and {label:editor.logic.actions_title}: {label:form_logic.actions.show_block}, {label:form_logic.actions.hide_block}, {label:form_logic.actions.require_answer}, {label:form_logic.actions.make_it_optional}, {label:form_logic.actions.enable_block}, {label:form_logic.actions.disable_block} or {label:form_logic.actions.set_value}. The list offers only what that field can do, and a display block can only be shown or hidden. '
      + 'A condition compares an answer with a {label:form_logic.value_source.fixed} or with another {label:form_logic.value_source.field}, and {label:form_logic.add_group} nests conditions joined by {label:form_logic.operators.and} or {label:form_logic.operators.or}. '
      + 'On a page break the rule can also {label:form_logic.actions.skip_to_page}, only to a later page; the questions on a skipped page are not asked, so they are not required either. '
      + 'For a follow-up question, set the field to hidden in its own settings and give it a rule that shows it; adding {label:form_logic.actions.require_answer} to the same rule makes it mandatory only when it appears. {label:editor.logic.copy_from} and {label:editor.logic.copy_to} reuse a rule, and once a form has rules, {label:editor.logic_overview.button} in the top bar lists them all and tries them on {label:editor.logic_overview.trial_title}. '
      + 'Rules run in the browser while the respondent answers and again on the server when the form is sent, and the answer to a question the respondent\'s own choices hid is not saved. Conditional logic comes with every plan.',
    location: {
      labelKeys: [
        'editor.field_panel.advanced_logic',
        'editor.logic.when_true',
        'editor.logic.actions_title',
        'form_logic.actions.show_block',
        'form_logic.actions.skip_to_page',
        'form_logic.actions.set_value',
        'form_logic.add_group',
        'editor.logic_overview.button',
      ],
      files: [
        'client/components/open/forms/components/form-logic-components/FormBlockLogicEditor.vue',
        'client/lib/forms/FormLogicPropertyResolver.js',
        'api/app/Service/Forms/FormLogicPropertyResolver.php',
        'api/app/Service/Forms/LogicHiddenAnswers.php',
      ],
    },
    docs: 'features/conditional-logic',
    see: ['option-scores'],
  },
  {
    // Points per answer, their total and a result per score range: what a
    // quiz, an assessment or a self-check is built from. SEO plan item #1 found
    // pages describing it with no entry for the assistant to answer from. The
    // facts are optionScores.js / OptionScoreResolver.php (scored select and
    // multi-select fields, an unanswered one blanks the total) and
    // ComputedScoreBands.vue (bands for a whole-number sum of points).
    id: 'option-scores',
    area: 'form-editor',
    summary: {
      en: 'Each option of a choice question can be worth points, a calculated field totals them, and each range of the total can show its own result paragraph. That is how a quiz, an assessment or a self-check is built.',
      he: 'לכל אפשרות בשאלת בחירה אפשר לתת ניקוד, שדה מחושב מסכם אותו, ולכל טווח של הסכום אפשר להציג פסקת תוצאה משלו. כך בונים מבחן, שאלון הערכה או בדיקה עצמית.',
    },
    asks: {
      he: [
        'איך נותנים ניקוד לתשובות',
        'איך בונים מבחן עם ציון',
        'איך מציגים תוצאה שונה לפי הציון',
        'אפשר לסכם נקודות מכמה שאלות',
        'איך בונים שאלון הערכה עם תוצאה',
      ],
      en: [
        'how do I give points to answers',
        'how do I build a quiz with a score',
        'how do I show a different result for each score range',
        'can I total points across questions',
        'how do I build an assessment with a result',
      ],
    },
    keywords: {
      he: ['ניקוד', 'נקודות', 'ציון', 'מבחן', 'בוחן', 'שאלון הערכה', 'טווח ניקוד', 'תוצאה'],
      en: ['score', 'points', 'quiz', 'assessment', 'score range', 'result', 'grading'],
    },
    knowledge:
      'In a single- or multiple-choice question, switch on {label:editor.field_options.option_scores.enable_label} and give each option its points. Points may be negative, an option left empty is worth 0, and a multiple-choice answer scores the sum of the options picked. '
      + 'A {ui:client/data/blocks_types.json|שדה מחושב} totals the scored questions with {label:editor.field_options.computed.calculation_sum}, and then offers {label:editor.field_options.computed.add_score_bands}: it splits the possible total into three ranges, each with a result paragraph the form shows when the total falls in it, and the ranges can be added, removed or moved under {label:editor.field_options.computed.bands_title}. '
      + 'Automatic ranges need a sum of whole-number points; for any other calculation, set the display conditions of the result paragraphs by hand. '
      + 'A scored question left unanswered leaves the total empty rather than counting it as 0, and the server calculates the total again when the response is saved. '
      + 'There is no answer key, no grading of free-text answers, no timer, no attempt limit and no question shuffling; only the order of a question\'s options can be shuffled, with {label:editor.field_options.shuffle_options}.',
    location: {
      labelKeys: [
        'editor.field_options.option_scores.enable_label',
        'editor.field_options.computed.calculation_sum',
        'editor.field_options.computed.add_score_bands',
        'editor.field_options.computed.bands_title',
      ],
      files: [
        'client/components/open/forms/fields/components/SelectOptionScores.vue',
        'client/components/open/forms/fields/components/ComputedScoreBands.vue',
        'client/lib/forms/computed/optionScores.js',
        'api/app/Service/Forms/Computed/OptionScoreResolver.php',
      ],
    },
    gates: [
      {
        // The points only count through a calculated field, and
        // ComputedFieldResolver calculates nothing while FORMY_COMPUTED_FIELDS
        // is off: no total, so no result range either.
        deployment: 'computed_fields',
        closed: 'Scoring needs calculated fields, which this installation has not switched on. {label:editor.field_options.option_scores.enable_label} can still be set on a choice question, but no total is calculated, so no result range is shown.',
      },
    ],
    docs: 'features/computed-variables',
    see: ['calculated-fields', 'conditional-logic'],
  },
  {
    id: 'repeatable-group',
    area: 'form-editor',
    summary: {
      en: 'A field that holds a list: several budget lines on one invoice, several participants on one registration. One person fills the form once and the response carries them all.',
      he: 'שדה שמכיל רשימה: כמה סעיפים תקציביים בחשבונית אחת, כמה משתתפים בהרשמה אחת. אדם אחד ממלא את הטופס פעם אחת והתגובה מכילה את כולם.',
    },
    asks: {
      he: [
        'איך מוסיפים כמה סעיפים תקציביים לחשבונית אחת',
        'אפשר להוסיף עוד שורה באותו טופס',
        'איך ממלאים כמה משתתפים בטופס אחד',
        'רוצה שהמשיב יוכל להוסיף עוד פריט',
        'לפצל חשבונית לכמה סעיפים',
      ],
      en: [
        'how do I split one invoice across several budget lines',
        'can a respondent add another row',
        'how do I collect several participants in one form',
        'I want an add another item button',
        'a repeating group of fields',
      ],
    },
    location: {
      // The block itself, then the settings that decide what one item holds
      // and how many there can be. The totals setting is listed because it is
      // the one that turns the list into a control rather than a note.
      labelKeys: [
        'editor.field_options.repeater.title',
        'editor.field_options.repeater.starter_prompt',
        'editor.field_options.repeater.limits_title',
        'editor.field_options.repeater.totals_enabled',
        'editor.field_options.repeater.total_must_equal',
        'forms.repeaterInput.add',
      ],
      files: [
        'client/components/open/forms/fields/components/RepeaterFieldOptions.vue',
        'client/components/forms/heavy/RepeaterInput.vue',
        'api/app/Service/Forms/RepeaterSchema.php',
      ],
    },
    // The prompt's core says how to add the block and its totals; this adds
    // the limits and, through the gate, what an owner without the plan is told.
    // The limits are RepeaterSchema's (MAX_CHILD_FIELDS, ENTRIES_CEILING,
    // DEFAULT_MAX_ENTRIES), and the block's name is blocks_types.json's title.
    knowledge:
      'Each item of a {ui:client/data/blocks_types.json|רשימת פריטים} holds up to 10 fields, set under {label:editor.field_options.repeater.fields_title}: text, number, dropdown, date, email, phone, checkbox, link or a calculated value. '
      + 'A file upload, a signature, a payment or another list cannot go inside an item; they stay outside the list, once per response. '
      + '{label:editor.field_options.repeater.limits_title} sets the minimum and maximum, up to 100 items in one response and 20 by default, and {label:editor.field_options.repeater.add_label} and {label:editor.field_options.repeater.entry_label} rename the button and each item for the respondent. '
      + 'A field inside an item can be shown only when an answer in the same item or elsewhere in the form matches, under {label:editor.field_options.repeater.condition_title}.',
    gates: [
      {
        // FormDefinitionValidator refuses a newly added list without the plan
        // feature, and AddFormBlock opens the upgrade instead of adding one. A
        // list already saved on a form stays saveable after a downgrade.
        feature: 'repeatable_groups',
        closed: 'Item lists come with the Basic plan and above. On this owner\'s plan the {ui:client/data/blocks_types.json|רשימת פריטים} block still appears in the block list, tagged {label:plan_limits.plan_labels.basic}, and choosing it opens {label:plan_limits.scenarios.repeatable_groups.title} instead of adding a field that could not be saved. A list already on a form stays there and keeps collecting responses after a downgrade; only adding a new one needs the plan.',
      },
    ],
    docs: 'features/repeatable-groups',
    see: ['item-rows'],
  },
  {
    id: 'item-rows',
    area: 'integrations',
    summary: {
      en: 'A response that carries a list can arrive as one spreadsheet row per item, each row also carrying the rest of the answers. Chosen when the connection is created, and fixed afterwards.',
      he: 'תגובה שמכילה רשימה יכולה להגיע כשורה נפרדת לכל פריט, כשכל שורה נושאת גם את שאר התשובות. נבחר ביצירת החיבור ואינו ניתן לשינוי אחר כך.',
    },
    asks: {
      he: [
        'איך גורמים לכל פריט לקבל שורה משלו בגיליון',
        'שלושה סעיפים תקציביים בשלוש שורות בגיליון',
        'אי אפשר לשנות את מבנה השורות בחיבור',
        'איך מייצאים שורה לכל פריט',
        'הקובץ צריך להגיע לדרייב רק פעם אחת',
      ],
      en: [
        'how do I get one spreadsheet row per item',
        'three budget lines as three rows in the sheet',
        'I cannot change the row layout on the connection',
        'how do I export one row per item',
        'the file should only reach Drive once',
      ],
    },
    location: {
      // Two surfaces that must agree: the connection, where the choice is made
      // once and then locked, and the export, where the same choice is offered
      // per download and costs nothing to change.
      labelKeys: [
        'integrations.google_sheets.row_mode_label',
        'integrations.google_sheets.row_mode_items',
        'integrations.google_sheets.row_mode_submission',
        'integrations.google_sheets.locked_row_mode',
        'editor.export.rows_summary',
        'editor.export.rows_items',
      ],
      files: [
        'client/components/open/integrations/GoogleSheetsIntegration.vue',
        'client/components/open/forms/FormExportModal.vue',
        'api/app/Service/Integrations/Sheets/SheetsItemRowWriter.php',
      ],
    },
    docs: 'features/repeatable-groups',
    see: ['repeatable-group'],
  },
  {
    // Answer engines told people Formy has no calculated field (SEO plan item
    // #12, 2026-10-16): one invented a Settings > Variables screen and an IF
    // function, one read a template that types its total by hand as the
    // product's limit. The facts below are the engine's own:
    // ArithmeticExpressionEvaluator::FUNCTIONS for what a formula may call,
    // ComputedFieldResolver for the caps (MAX_COMPUTED_FIELDS,
    // MAX_FORMULA_LENGTH) and for "an empty source blanks the result".
    id: 'calculated-fields',
    area: 'form-editor',
    summary: {
      en: 'A calculated field works a number out of other answers while the form is being filled in: a total, quantity times price, VAT, a score or the time between two dates. The server calculates it again when the response is saved.',
      he: 'שדה מחושב מחשב מספר מתוך תשובות אחרות בזמן המילוי: סכום, כמות כפול מחיר, מע״מ, ניקוד או הזמן בין שני תאריכים. השרת מחשב אותו שוב כשהתגובה נשמרת.',
    },
    asks: {
      he: [
        'איך מוסיפים שדה שמחשב סכום',
        'אפשר שהטופס יכפיל כמות במחיר',
        'איך מוסיפים מע״מ לסכום בטופס',
        'איך מחשבים ציון מהתשובות',
        'איך מחשבים כמה שעות עברו בין שעת התחלה לשעת סיום',
        'יש בטופס נוסחאות כמו באקסל',
      ],
      en: [
        'how do I add a field that calculates a total',
        'can the form multiply quantity by price',
        'how do I add VAT to an amount in the form',
        'how do I score the answers',
        'how do I calculate the hours between a start and an end time',
        'does the form support formulas like Excel',
      ],
    },
    keywords: {
      he: ['שדה מחושב', 'חישוב', 'נוסחה', 'סכום', 'סה״כ', 'מע״מ', 'כמות', 'מחיר', 'ניקוד', 'ציון', 'הפרש'],
      en: ['calculated field', 'computed', 'formula', 'calculation', 'total', 'sum', 'vat', 'price', 'score', 'difference'],
    },
    location: {
      labelKeys: [
        'editor.field_options.computed.section_title',
        'editor.field_options.computed.mode_label',
        'editor.field_options.computed.calculation_label',
        'editor.field_options.computed.insert_reference',
        'editor.field_options.computed.advanced_label',
        'editor.field_options.computed.formula_label',
        'editor.field_options.computed.template_label',
        'editor.field_options.option_scores.enable_label',
      ],
      files: [
        'client/components/open/forms/fields/components/ComputedFieldOptions.vue',
        'client/components/open/forms/fields/components/ComputedFormulaBuilder.vue',
        'client/lib/forms/computed/evaluateExpression.js',
        'api/app/Service/Forms/Computed/ComputedFieldResolver.php',
      ],
    },
    knowledge:
      'A {ui:client/data/blocks_types.json|שדה מחושב} is added from the block list like any other field; there is no separate variables screen. In its settings, {label:editor.field_options.computed.mode_label} is {label:editor.field_options.computed.mode_number}, {label:editor.field_options.computed.mode_time} or {label:editor.field_options.computed.mode_date_part}. '
      + 'For a number, pick {label:editor.field_options.computed.calculation_label}: {label:editor.field_options.computed.calculation_sum}, {label:editor.field_options.computed.calculation_difference}, {label:editor.field_options.computed.calculation_average}, {label:editor.field_options.computed.calculation_product} or {label:editor.field_options.computed.calculation_negate}, and add each source with {label:editor.field_options.computed.insert_reference}. '
      + 'Anything else is a {label:editor.field_options.computed.formula_label} under {label:editor.field_options.computed.advanced_label}: + - * / and brackets, numbers, field references, and only the functions ABS, CEIL, FLOOR, ROUND (up to 10 decimals), MIN, MAX, MONTH, YEAR and DAY. There is no IF, no comparison, no text and no percent sign, so 18% VAT is written as * 0.18 or * 1.18, and ROUND(..., 2) keeps two decimals. '
      + 'A formula reads number fields, other calculated fields, dates, and choice questions whose options carry points under {label:editor.field_options.option_scores.enable_label}; points can stand for prices, or for 0 and 1 to switch part of a formula on or off. '
      + 'A formula holds up to 1,024 characters and a form up to 50 calculated fields, items of an item list included; past 50 none of them is calculated. When a field the formula reads is empty, the result stays empty rather than counting it as zero. '
      + 'The respondent watches the result update while filling in. On submit the server calculates it again, ignores any value the browser sent, and saves it with the response: the responses table, the PDF, notification emails, exports and Google Sheets all show it. '
      + '{label:editor.field_options.computed.template_label} wraps the result in a sentence, such as a total with a currency sign. A calculated field cannot read an item list as a whole: totalling the items is the list\'s own summary setting.',
    gates: [
      {
        // ComputedFieldResolver returns nothing while FORMY_COMPUTED_FIELDS is
        // off; the block stays authorable so saved forms keep loading.
        deployment: 'computed_fields',
        closed: 'Calculated fields are not switched on on this installation. The {ui:client/data/blocks_types.json|שדה מחושב} block can still be added and saved, but no value is calculated or stored, so it is not a way to compute anything here.',
      },
    ],
    docs: 'features/computed-variables',
    see: ['repeatable-group'],
  },
  // The scan field (SEO #17). Verified on 2026-10-17 on a local stack in
  // Chromium with a simulated camera: QR, EAN-13, EAN-8, UPC-A, Code 128 and
  // Code 39 decode; UPC-E is offered by FieldOptions but @zxing/library's
  // UPCEReader cannot return a result, so the knowledge says not to promise it.
  // The embed snippets create frames without allow="camera"
  // (EmbedCode.vue, public/widgets/embed.js, public/widgets/formy-sdk.js).
  {
    id: 'barcode-scanner',
    area: 'form-editor',
    summary: {
      en: "A form field that opens the respondent's camera in the browser and reads a barcode or a QR code into the answer, with no app.",
      he: 'שדה בטופס שפותח את המצלמה של מי שממלא, בדפדפן ובלי אפליקציה, וקורא ברקוד או קוד QR אל תוך התשובה.',
    },
    asks: {
      he: [
        'אפשר לסרוק ברקוד בטופס',
        'איך מוסיפים סורק ברקוד לטופס',
        'אפשר לסרוק קוד QR לתוך שדה בטופס',
        'אילו סוגי ברקוד הסורק קורא',
        'למה הסורק לא נפתח בטופס שמוטמע באתר',
        'אפשר לעשות ספירת מלאי עם סריקת ברקוד בטלפון',
      ],
      en: [
        'can respondents scan a barcode into the form',
        'how do I add a barcode scanner field',
        'which barcode types does the scanner read',
        'why does the scanner not open in an embedded form',
        'can I count stock by scanning barcodes with a phone',
      ],
    },
    keywords: {
      he: ['ברקוד', 'סורק ברקוד', 'קורא ברקוד', 'סריקת ברקוד', 'מצלמה', 'ספירת מלאי'],
      en: ['barcode', 'barcode scanner', 'scan into field', 'camera', 'ean', 'upc', 'code 128', 'inventory'],
    },
    location: {
      labelKeys: [
        'editor.field_panel.add_field',
        'editor.field_panel.input_fields',
        'editor.field_options.barcode_reader',
        'editor.field_options.decoders',
        'forms.barcodeInput.clickToOpenCamera',
        'forms.cameraUpload.allowCameraPermission',
      ],
      files: [
        'client/data/blocks_types.json',
        'client/components/open/forms/fields/components/FieldOptions.vue',
        'client/components/forms/heavy/BarcodeInput.vue',
        'client/components/forms/heavy/components/CameraUpload.vue',
      ],
    },
    knowledge:
      'In the editor, {label:editor.field_panel.add_field} lists the {ui:client/data/blocks_types.json|קורא ברקוד} block under {label:editor.field_panel.input_fields}, and {ui:client/data/blocks_types.json|קורא קוד QR}, which is the same field with only the QR decoder. '
      + 'In the field settings, under {label:editor.field_options.barcode_reader}, {label:editor.field_options.decoders} chooses what it reads: a new field reads {label:editor.field_options.decoder_qr}, {label:editor.field_options.decoder_ean13} and {label:editor.field_options.decoder_ean8}, and {label:editor.field_options.decoder_upca}, {label:editor.field_options.decoder_code128} and {label:editor.field_options.decoder_code39} can be added. {label:editor.field_options.decoder_upce} is listed too but does not decode, so never promise it. A field reads only the formats ticked. '
      + 'The respondent taps {label:forms.barcodeInput.clickToOpenCamera}; the camera opens inside the field, the rear one first on a phone, and the first code read is written into the field and closes the camera. It is one code per field per tap: there is no continuous multi-scan, the field cannot go inside an item list, and it has no text box, so a label that may be damaged needs a separate text field. {label:forms.barcodeInput.clearValue} clears the code to scan again. '
      + 'Scanning needs the form link itself, served over HTTPS, and the respondent allowing the camera; refused, the field shows {label:forms.cameraUpload.allowCameraPermission}. It does not open inside a form embedded with the embed code or the popup, because the frame is not given the camera: send the form link instead. Once the form has loaded, decoding works offline, but submitting needs a connection. '
      + 'Only the decoded text is saved, never the camera image. It shows in the responses table, in exports (as text in Excel), in Google Sheets and in the response PDF; conditional logic can test it, a prefilled link can fill it, and {label:editor.form_settings.submission.action_update} can match on it to update the earlier response instead of adding one.',
    see: ['qr-code', 'embed-form', 'url-prefill', 'conditional-logic'],
  },
  /**
   * The four entries below are here because of a support question — "אני צריך
   * לדעת לגבי הפריטיות של המידע שממלאים בשאלון" — that nothing in the product
   * could answer without guessing. The privacy policy and the features page
   * both described controls in prose, and prose is exactly what goes quietly
   * stale: `scripts/check-commercial-claims.sh` now pins the claims those pages
   * are allowed to make, and these pin where the controls actually live.
   *
   * None of them carry a `docs` slug. The full written answer is
   * `docs/security/respondent-data-privacy.md`, and `security/` is in
   * `INTERNAL_DOCS` on purpose — it is written for support, cites file paths,
   * and lists our own gaps. The build would reject it, which is the guard
   * working. Cite the screen instead; that is what a customer can open.
   */
  {
    id: 'tracking-consent',
    area: 'privacy',
    summary: {
      en: "A form owner's own Google Analytics, Meta Pixel or Tag Manager only loads after the respondent agrees, asked once per form and never inside an embed. Tag Manager also needs the form to be shown on the owner's own domain, and connecting a domain is currently off.",
      he: 'כלי מדידה של בעל הטופס — Google Analytics,\u200F Meta Pixel או Tag Manager — נטענים רק אחרי שהממלא אישר, נשאל פעם אחת לכל טופס ולעולם לא בתוך הטמעה. Tag Manager נטען רק בטופס שמוצג בדומיין של בעליו, וחיבור דומיין כבוי כרגע בשירות.',
    },
    asks: {
      he: [
        'האם הטופס עוקב אחרי מי שממלא אותו',
        'מתי נטענים הפיקסל והאנליטיקס בטופס',
        'אפשר למלא את הטופס בלי מדידה',
        'למה מופיעה בקשת אישור מדידה בטופס',
      ],
      en: [
        'does the form track respondents',
        'when do the pixel and analytics load on a form',
        'can someone fill the form without being measured',
        'why is there a measurement consent prompt on my form',
      ],
    },
    keywords: {
      he: ['פיקסל', 'אנליטיקס', 'מדידה', 'עוגיות', 'קוקיז', 'הסכמה', 'מעקב'],
      en: ['pixel', 'analytics', 'tag manager', 'gtm', 'cookies', 'consent', 'tracking'],
    },
    knowledge:
      'An owner can add their own Google Analytics or Meta Pixel to a form in the editor under {label:editor.settings_button}, the {label:editor.settings_modal.analytics} tab, {label:forms.stats.settings.provider_label}; Google Tag Manager is listed there too, but it works only on a form shown on the owner\'s own domain, and connecting a domain is currently off. '
      + 'Google Tag Manager, including a container id saved under Google Analytics, loads only on a form shown on the owner\'s own domain, never at Formy\'s own address, and connecting a domain is currently off, so without a domain the owner chooses Google Analytics or Meta Pixel. '
      + 'Nothing loads until the respondent agrees: the public form asks once per form, naming the tool, with {label:forms.tracking_consent.accept} and {label:forms.tracking_consent.decline}, and declining never stops anyone filling in or submitting the form. '
      + 'Inside an embed on another website the scripts do not run at all, because the form cannot know what that page already asked. '
      + 'So the tool will count fewer visits than the form receives responses, by however many people decline — that is the consent working, not a fault. '
      + 'Once it loads the tool records a page view, and after each submission the server accepted it receives one event: Lead for Meta Pixel, with no value or parameters, and form_submit with form_id and form_slug for Google Analytics and Tag Manager. '
      + 'A form takes one tool; to measure in several, the owner chooses Google Tag Manager, on a form shown on their own domain, and sets them up inside its container, but connecting a domain is currently off. '
      + 'The tool never loads while the form uses the {label:editor.form_settings.privacy.preset_protected_title} preset, or in the links a signing round sends. '
      + 'Formy sends nothing from its servers to these tools: there is no Meta Conversions API or Google Analytics Measurement Protocol connection. '
      + 'After consent the tool receives the page address like any website does, including values carried in a prefilled link, so personal details should not travel in the link of a measured form.',
    gates: [
      {
        // FormAnalyticsSettings.vue opens the upgrade modal instead of saving
        // a provider without it, and FormCleaner strips `analytics` from the
        // public form.
        feature: 'analytics',
        closed: 'Adding the owner\'s own Google Analytics, Meta Pixel or Google Tag Manager to a form comes with the Basic plan and above: on this owner\'s plan the {label:editor.settings_modal.analytics} tab shows an upgrade notice instead of saving one. Whatever the plan, such a tool loads only after the respondent agrees, never inside an embed, and Google Tag Manager only on a form shown on the owner\'s own domain; connecting a domain is currently off.',
      },
    ],
    location: {
      // Two sides of one control, and they belong to different people. The
      // owner chooses a provider in the editor; the respondent decides whether
      // it runs, on the public page. Naming only the first would answer the
      // owner's question and miss entirely the one that was actually asked.
      labelKeys: [
        'forms.stats.settings.provider_label',
        'forms.stats.settings.description',
        'forms.tracking_consent.title',
        'forms.tracking_consent.description',
        'forms.tracking_consent.accept',
        'forms.tracking_consent.decline',
      ],
      files: [
        'client/components/open/forms/components/form-components/FormAnalyticsSettings.vue',
        'client/components/open/forms/FormTrackingConsent.vue',
        'client/components/open/forms/FormAnalyticsScript.vue',
        'client/lib/privacy/form-tracking-consent.js',
      ],
    },
    docs: 'features/form-privacy',
    see: ['ip-collection', 'submission-retention'],
  },
  {
    id: 'ip-collection',
    area: 'privacy',
    summary: {
      en: "Respondent IP addresses are stored only when the owner turns it on, and only on Basic and above. Off is the default.",
      he: 'כתובות IP של משיבים נשמרות רק אם בעל הטופס הפעיל את זה, ורק במסלול Basic ומעלה. ברירת המחדל היא כבוי.',
    },
    asks: {
      he: [
        'האם נשמרת כתובת ה-IP של מי שממלא',
        'איך מכבים איסוף כתובות IP',
        'איזה מידע נאסף מעבר לתשובות עצמן',
      ],
      en: [
        'is the respondent IP address stored',
        'how do I turn off IP collection',
        'what is collected beyond the answers themselves',
      ],
    },
    keywords: {
      he: ['כתובת IP', 'איי פי', 'מיקום', 'מעקב'],
      en: ['ip address', 'ip tracking', 'location'],
    },
    knowledge:
      'Storing each respondent\'s IP address is off by default. It is switched on per form under {label:editor.settings_button}, the {label:editor.settings_modal.submission} tab, {label:editor.form_settings.submission.collect_ip}. '
      + 'Collect it when there is a reason — fraud review, a signed document\'s evidence — and leave it off when there is not: an IP address identifies a person under most privacy rules. '
      + 'Beyond the answers, a response always records the campaign parameters of the link it came from, and on a form with a signature the evidence tying the signature to the answers.',
    gates: [
      {
        feature: 'ip_tracking',
        // Double-gated in `StoreFormSubmissionJob`: the form flag and the plan
        // feature. The toggle on a plan without it stores nothing.
        closed: 'Storing respondents\' IP addresses comes with the Basic plan and above. This owner\'s plan does not include it: the {label:editor.form_settings.submission.collect_ip} switch in the {label:editor.settings_modal.submission} settings tab shows an upgrade notice, and turning it on would store nothing.',
      },
    ],
    location: {
      labelKeys: [
        'editor.form_settings.submission.collect_ip',
        'editor.form_settings.submission.collect_ip_help',
        'editor.form_settings.submission.collect_partial',
      ],
      files: [
        'client/components/open/forms/components/form-components/FormSubmissionSettings.vue',
        'api/app/Jobs/Form/StoreFormSubmissionJob.php',
      ],
    },
    // Double-gated in `StoreFormSubmissionJob`: the form flag *and* the plan
    // feature. Turning the toggle on under a plan without `ip_tracking` stores
    // nothing, so "I enabled it and there is no IP column" is a plan question.
    docs: 'features/form-privacy',
    see: ['tracking-consent', 'submission-retention'],
  },
  {
    id: 'submission-retention',
    area: 'privacy',
    summary: {
      en: "A form can delete its own responses after a set period. Deletion is permanent, and signed submissions are held back from it.",
      he: 'אפשר להגדיר לטופס מחיקה אוטומטית של תגובות אחרי תקופה שנקבעת. המחיקה סופית, ותגובות חתומות מוחרגות ממנה.',
    },
    asks: {
      he: [
        'כמה זמן נשמרות התגובות',
        'איך מוחקים תגובות אוטומטית אחרי תקופה',
        'אפשר לשחזר תגובה שנמחקה',
      ],
      en: [
        'how long are responses kept',
        'how do I auto-delete responses after a period',
        'can a deleted response be restored',
      ],
    },
    keywords: {
      he: ['מחיקה אוטומטית', 'שמירת מידע', 'תקופת שמירה', 'מדיניות שמירה', 'למחוק תגובות ישנות'],
      en: ['retention', 'auto delete', 'data retention', 'delete old responses'],
    },
    knowledge:
      'Responses are kept until someone deletes them, unless the form deletes them itself: under {label:editor.settings_button}, the {label:editor.settings_modal.submission} tab, {label:editor.form_settings.submission.retention_title}, switch on {label:editor.form_settings.submission.retention_toggle} and set {label:editor.form_settings.submission.retention_delete_after} in days, weeks, months or years. '
      + 'Deletion is permanent: there is no restore and no copy kept anywhere else. '
      + 'Signed responses are held back from automatic deletion, so a retention period never destroys signature evidence. '
      + 'A copy an integration already delivered — a spreadsheet row, an email, a Drive file — is not deleted with it.',
    location: {
      labelKeys: [
        'editor.form_settings.submission.retention_title',
        'editor.form_settings.submission.retention_description',
        'editor.form_settings.submission.retention_toggle',
        'editor.form_settings.submission.retention_delete_after',
        'editor.form_settings.submission.retention_warning_title',
      ],
      files: [
        'client/components/open/forms/components/form-components/FormSubmissionSettings.vue',
        'api/app/Console/Commands/PurgeExpiredFormSubmissions.php',
      ],
    },
    docs: 'features/form-privacy',
    see: ['ip-collection', 'tracking-consent'],
  },
  {
    id: 'masked-input',
    area: 'privacy',
    summary: {
      en: "A text field can be masked so its characters are hidden while being typed. It hides the value on the respondent's screen only — it is not encryption, and the value is readable in the responses view.",
      he: 'אפשר להגדיר שדה טקסט כמוסתר, כך שהתווים לא נראים בזמן ההקלדה. זה מסתיר את הערך על המסך של הממלא בלבד — זו לא הצפנה, והערך נקרא כרגיל במסך התגובות.',
    },
    asks: {
      he: [
        'איך מסתירים שדה ת"ז בזמן ההקלדה',
        'יש שדה סיסמה בטופס',
        'האם שדה מוסתר גם מוצפן',
      ],
      en: [
        'how do I hide an id number field while typing',
        'is there a password field in the form',
        'is a masked field also encrypted',
      ],
    },
    keywords: {
      he: ['שדה סיסמה', 'הסתרה', 'כוכביות', 'תעודת זהות', 'הצפנה', 'קלט מוסתר'],
      en: ['password field', 'mask', 'hidden input', 'asterisks', 'encryption'],
    },
    knowledge:
      'A short text field can hide what is typed behind asterisks: in the field\'s own settings, {label:editor.field_options.secret_input}. '
      + 'It protects the value on the respondent\'s screen only, for example while filling the form in public. It is not encryption: the value is stored normally and is readable in the responses, exports and integrations. '
      + 'It cannot be combined with a multi-line field.',
    gates: [
      {
        feature: 'secret_input',
        closed: 'Hiding a field\'s characters while typing comes with the Lite plan and above. On this owner\'s plan the {label:editor.field_options.secret_input} switch shows an upgrade notice. Either way it only hides the value on screen; it never encrypts it.',
      },
    ],
    location: {
      // The summary says what it is *not* on purpose. A control named "hidden
      // input" invites the assumption that it protects the stored value, and
      // someone putting a national id behind it deserves to be told otherwise
      // before they collect a thousand of them.
      labelKeys: ['editor.field_options.secret_input'],
      files: [
        'client/components/open/forms/fields/components/FieldOptions.vue',
        'client/components/open/forms/BlockRenderer.vue',
      ],
    },
    docs: 'features/form-privacy',
    see: ['ip-collection'],
  },
  ...knowledgeCapabilities,
]

export default capabilities

/**
 * Docs pages the assistant is allowed to cite, beyond the ones capabilities
 * already point at.
 *
 * Deny by default, and the default is what matters here. `docs/` is mostly not
 * customer material: of the files containing Hebrew, nearly all are SEO audits,
 * competitor analysis, keyword research, decision logs and internal runbooks.
 * A corpus built by pointing a crawler at the directory would answer a
 * customer's question about prefill with our own competitive positioning, and
 * would do it in fluent Hebrew.
 *
 * So nothing is citable unless it is named — here, or by a capability above.
 * `INTERNAL_DOCS` is the belt to that braces: even a named page is rejected if
 * it lives somewhere internal, so a careless addition fails the build rather
 * than shipping.
 */
export const citableDocs = [
  'features/choice-fields',
  'features/computed-variables',
  'features/conditional-logic',
  'features/google-drive',
  'embedding/editor-embed',
  'embedding/javascript-sdk',
]

/**
 * Path prefixes that may never be cited, whatever else says otherwise.
 *
 * Written as prefixes rather than a list of files because the risk is the file
 * that has not been written yet: next quarter's audit lands in `seo/` and is
 * excluded on arrival, without anyone having to remember this rule exists.
 */
export const INTERNAL_DOCS = [
  'seo/',
  'competitive/',
  'contributing/',
  'deployment/',
  'configuration/',
  'front-end/',
  'security/',
  // Engineering notes on tracking the OpnForm fork: upstream commit SHAs,
  // Formy's own HEAD, and which upstream release a migration targets. None of
  // it describes anything an owner can do with a form, and it names another
  // project a customer has no reason to be pointed at.
  'upstream/',
  // Payment-processor internals rather than customer billing help. They are
  // never the answer to a question about forms; customer-facing billing help
  // belongs in `features/` and must be allowlisted by name.
  'billing/',
  // Engineering notes for the MCP server: protocol revisions, operation
  // schemas, durable-job internals, and the qualification records for each
  // consumer. They describe how Formy talks to an LLM client, not anything an
  // owner does with a form. Customer-facing MCP setup help belongs in
  // `features/` and must be allowlisted by name.
  'development/',
  // Growth decisions for the owner: partner economics, costs and outreach
  // copy that is not yet an offer. Never an answer to a customer.
  'growth/',
  // The customer-story pipeline: outreach copy, the consent and interview
  // form and the publishing runbook. A published story is a /customers page,
  // never these drafts.
  'customers/',
  // Marketplace listings: the owner's account steps, review-form answers and
  // listing drafts for Make, Zapier, the MCP Registry and the AI directories.
  // Customer setup help belongs in `features/` or `integrations/`.
  'marketplaces/',
  // The signing data report's operator runbook (production account and log
  // names), methodology notes and press pitch draft. A published report is a
  // /reports page, not these notes.
  'reports/',
  // Regulatory filings: the specification sent to the Tax Authority with the
  // remote-signing registration request (Form 125), and its screenshots. A
  // submission to a regulator, never an answer to a customer.
  'compliance/',
  // Change records for the legal pages: old and new wording, the reasons and
  // sources, the notice email's send steps and the questions left open. The
  // customer's text is /privacy-policy and /terms-conditions, never these.
  'legal/',
  // Formy for Fireberry engineering records: what the platform was verified
  // to do, and the accessibility review of an app not open to customers yet.
  'fireberry/',
]

/** Single files that are internal despite not living under an internal prefix. */
export const INTERNAL_DOC_FILES = [
  // Engineering workflow for the Hebrew/RTL accessibility audit. The customer
  // statement is the /accessibility-statement page, not this doc.
  'accessibility-israel',
  'actor-abstraction',
  // Operator runbook for /admin/costs: vendor balances, quotas and alerts.
  'admin-costs-runbook',
  'authoring-audit',
  // Hebrew guide for support and staff on payments in forms, with the staff
  // test script against Cardcom's public test terminal. Internal while the
  // integration is not open to customers.
  'cardcom-payments-admin-guide-he',
  // Operator runbook for payments in forms: switches, the kill switch, alerts
  // and reconciliation for an integration that is not open to customers yet.
  'cardcom-payments-runbook',
  // Operator runbook for the CashCow app: registration values, secrets and
  // incident steps. The merchant guide is integrations/cashcow.
  'cashcow-integration-runbook',
  // Operator runbook for enterprise contracts: provisioning a customer such as
  // National Insurance (BTL), its quotas, packs and hours, and where each
  // promise of its quote lives in the product. Staff procedure, priced per
  // customer.
  'enterprise-contracts-runbook',
  'enterprise-document-conversion',
  // Operator runbook for the Fireberry CRM app: switches, sign-in, the
  // trial, registration and incident steps, for an app still private.
  'fireberry-integration-runbook',
  'first-touch-attribution',
  'guarantor-signing-workflow',
  'hebrew-rtl-workflow',
  'item-rows-runbook',
  // Architecture notes for the MCP server: the OAuth/session foundation and
  // the HTTP transport boundary. Engineering records, not customer help.
  'mcp-foundation',
  'mcp-http-boundary',
  'morning-integration-runbook',
  // Operator runbook for repairing server PDFs that printed without their
  // stored images (the repair command, its dry run and the audit trail).
  'pdf-image-repair-runbook',
  'rental-signing-workflow',
  'seo-gsc-opportunity-loop',
  'seo-indexability',
  'signing-legal-research',
  'signing-legal-signoff',
  // Operator runbook for Document Studio's power switch: modes, ECS service
  // names, alarms and emergency steps. Staff procedure, not customer help.
  'studio-power-runbook',
  'tech-stack',
]

/**
 * Everything in `docs/` that is written for a customer to read.
 *
 * This exists so that "unclassified" is not a state a page can be in. The deny
 * list above stops what we already know is internal; this stops what nobody has
 * looked at yet. A directory added next quarter belongs to one of these two
 * lists, and `capability-manifest.test.ts` fails until someone says which —
 * which is a thirty-second decision at the moment of writing, and an
 * archaeology exercise a year later.
 *
 * The failure being prevented is specific. Today only named pages are citable,
 * so an unclassified directory is harmless. The moment anything retrieves over
 * this tree more broadly, an unclassified directory is a leak, and it will be a
 * leak written in fluent Hebrew about a competitor or an unreleased payment
 * integration. Classifying now costs nothing; classifying then requires
 * remembering that this rule exists.
 *
 * Being listed here does not make a page citable. It only records that it is
 * not secret. Citation still requires a `citableDocs` entry or a capability
 * pointing at it.
 */
export const PUBLIC_DOCS = ['api-reference/', 'embedding/', 'features/', 'integrations/', 'snippets/']

/** Root-level pages written for customers. Siblings of internal root files. */
export const PUBLIC_DOC_FILES = [
  'hr-appraisal-fit',
  'hr-onboarding-workflow',
  'introduction',
  'morning-integration-admin-guide-he',
]
