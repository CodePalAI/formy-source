/**
 * @fileoverview Integrations knowledge for the in-editor form assistant.
 * Every interface label is resolved by the capability-manifest build.
 */
export const integrationsCapabilities = [
  {
    id: 'email-notifications',
    area: 'integrations',
    summary: {
      en: 'Email notifications send the owner a configurable submission email, and an email-field shortcut can send a PDF copy to the respondent.',
      he: 'התראות אימייל שולחות לבעל הטופס הודעת תגובה מותאמת, וקיצור בשדה אימייל יכול לשלוח למשיב עותק PDF.',
    },
    asks: {
      he: [
        'איך מקבלים מייל כשמישהו שולח טופס',
        'איך שולחים אישור במייל למי שמילא',
        'איך מוסיפים עוד נמענים להתראת אימייל',
        'למה בחינם אי אפשר לשלוח מייל לכתובת אחרת',
        'איפה עורכים את נושא המייל והתוכן',
        'איך שולחים עותק PDF למשיב',
      ],
      en: [
        'how do I get an email on each submission',
        'send a confirmation email to the respondent',
        'add more recipients to the email notification',
        'why can free only email my own address',
        'where do I edit the email subject and content',
      ],
    },
    keywords: {
      he: ['אימייל', 'מייל', 'התראה', 'אישור', 'עותק', 'נמענים', 'משיב', 'שליחה אל'],
      en: ['email', 'notification', 'confirmation', 'respondent copy', 'recipient', 'subject', 'mail'],
    },
    // EmailIntegration.php enforces one owner-address recipient without email_advanced_recipients.
    knowledge:
      'The owner notification is the Email Notification integration on the form page integrations tab: add the email card, then edit {label:integrations.email.fields.send_to_label}, {label:integrations.email.fields.sender_name_label}, {label:integrations.email.fields.subject_label}, {label:integrations.email.fields.content_label}, and the submission-data toggles. '
      + 'The respondent copy is configured from an email question in the editor side panel, under {label:editor.field_panel.submission_copy.title}; {label:editor.field_panel.submission_copy.enable} creates or attaches an email integration addressed to that field, and {label:editor.field_panel.submission_copy.edit_template} opens the email template. '
      + 'On Free, the email integration can be saved only with one fixed recipient and that recipient must be the signed-in owner\'s own email address; field recipients, multiple fixed addresses, and any other address need the advanced-recipient feature. '
      + 'The email card can also include response data, hidden fields, uploaded images, reply-to, and an edit-response link when the separate editable-submissions feature allows it.',
    extras: [
      {
        feature: 'email_advanced_recipients',
        open: 'This workspace can use advanced email recipients: {label:integrations.email.send_to_help_pro} It can also send the respondent copy to the address typed into an email field.',
        closed: 'Advanced email recipients are not included on this plan: notifications can go only to the owner\'s own address, and the screen says so with an upgrade link. Lite and above unlock several recipients and sending to an email typed into the form.',
      },
    ],
    location: {
      labelKeys: [
        'integrations.email.fields.send_to_label',
        'integrations.email.fields.subject_label',
        'integrations.email.fields.content_label',
        'editor.field_panel.submission_copy.title',
        'editor.field_panel.submission_copy.enable',
        'editor.field_panel.submission_copy.edit_template',
      ],
      files: [
        'client/components/open/integrations/EmailIntegration.vue',
        'client/components/open/forms/fields/components/EmailFieldSubmissionCopySettings.vue',
        'api/app/Integrations/Handlers/EmailIntegration.php',
        'api/app/Service/Forms/EmailFieldSubmissionCopyService.php',
      ],
    },
    see: [],
  },
  {
    id: 'sms-notifications',
    area: 'integrations',
    summary: {
      en: 'SMS notifications send an operational text message to fixed mobile recipients or to the respondent, after plan and service availability checks.',
      he: 'התראות SMS שולחות הודעה תפעולית לנמענים ניידים קבועים או למשיב, אחרי בדיקת מסלול וזמינות שירות.',
    },
    asks: {
      he: [
        'אפשר לקבל SMS על כל תגובה חדשה',
        'שישלח לי הודעה לנייד כשמישהו ממלא',
        'לשלוח ללקוח SMS אחרי שמילא',
        'אפשר לשלוח SMS כשנכנסת תגובה',
        'איך שולחים הודעת SMS למשיב',
        'כמה מספרים אפשר לשים בהתראת SMS',
        'למה כרטיס SMS לא זמין',
        'איזה שדה צריך בשביל SMS למשיב',
        'מה מגבלת האורך של הודעת SMS',
      ],
      en: [
        'send an SMS when a submission arrives',
        'send an SMS to the respondent',
        'how many SMS recipients can I add',
        'why is SMS unavailable',
        'SMS message length limit',
      ],
    },
    keywords: {
      he: ['SMS', 'סמס', 'מסרון', 'טלפון', 'נייד', 'הסכמה', 'קרדיטים', 'התראת SMS', 'הודעה לנייד', 'לנייד'],
      en: ['sms', 'text message', 'mobile', 'phone', 'consent', 'credits', 'recipient'],
    },
    // SmsIntegrationSettings.php sets MAX_RECIPIENTS = 10 and MAX_MESSAGE_LENGTH = 1000.
    knowledge:
      'The SMS card is {label:integrations.sms.name} on the integrations tab. It sends an operational SMS only for completed submissions that pass the integration logic. '
      + 'In {label:integrations.sms.recipient_mode}, choose fixed mobile numbers ({label:integrations.sms.mode_fixed}) or the respondent ({label:integrations.sms.mode_respondent}). Fixed mode uses {label:integrations.sms.recipients} and requires {label:integrations.sms.fixed_consent}; respondent mode uses {label:integrations.sms.phone_field} plus {label:integrations.sms.consent_field}. '
      + 'The consent field must be a visible active checkbox with the approved wording shown in the card; hidden, disabled, prefilled, PDF-only, or differently worded fields do not qualify. '
      + 'One SMS integration accepts up to 10 unique mobile recipients, and {label:integrations.sms.message} is plain text up to 1,000 UTF-8 characters after field values are inserted. The events log shows accepted, unknown, skipped, and failed outcomes; an SMS failure does not send a fallback email.',
    gates: [
      {
        feature: 'phone_delivery',
        closed: 'SMS notifications need the phone-delivery feature, which starts on Lite and above and is withheld on trials. On Free or a trial the integration is not usable and the card directs the owner to upgrade before phone messages can be sent.',
      },
      {
        deployment: 'sms',
        closed: 'SMS sending is not switched on for this workspace or installation. The card can show {label:integrations.sms.unavailable_title} with {label:integrations.sms.unavailable_description}; this is service availability, not a plan upsell.',
      },
    ],
    location: {
      labelKeys: [
        'integrations.sms.name',
        'integrations.sms.recipient_mode',
        'integrations.sms.recipients',
        'integrations.sms.phone_field',
        'integrations.sms.consent_field',
        'integrations.sms.message',
        'integrations.sms.unavailable_title',
      ],
      files: [
        'client/components/open/integrations/SmsIntegration.vue',
        'api/app/Integrations/Handlers/SmsIntegration.php',
        'api/app/Service/Integrations/Sms/SmsIntegrationSettings.php',
      ],
    },
    see: [],
  },
  {
    id: 'slack-discord-telegram',
    area: 'integrations',
    summary: {
      en: 'Slack, Discord, and Telegram notifications are Basic-and-above integrations; Slack and Discord use incoming webhooks, while Telegram uses a connected Telegram account.',
      he: 'התראות Slack, Discord ו-Telegram זמינות מבייסיק ומעלה; Slack ו-Discord משתמשות ב-webhook נכנס, ו-Telegram בחשבון Telegram מחובר.',
    },
    asks: {
      he: [
        'איך שולחים תגובות לסלאק',
        'אפשר לקבל התראות בדיסקורד',
        'איך מחברים טלגרם לטופס',
        'למה Slack נעול',
        'האם Telegram זה כתובת Webhook',
        'איזה מסלול צריך בשביל Slack Discord Telegram',
      ],
      en: [
        'send submissions to Slack',
        'Discord notifications',
        'connect Telegram to a form',
        'why is Slack locked',
        'does Telegram use a webhook URL',
      ],
    },
    keywords: {
      he: ['Slack', 'סלאק', 'Discord', 'דיסקורד', 'Telegram', 'טלגרם', 'וובהוק', 'ערוץ'],
      en: ['slack', 'discord', 'telegram', 'webhook', 'incoming webhook', 'bot', 'channel'],
    },
    // SlackIntegration.php and DiscordIntegration.php validate only their own incoming-webhook hosts; TelegramIntegration.php requires OAuth and a bot token.
    knowledge:
      'Slack, Discord, and Telegram are the pro-integrations group. Slack uses {label:integrations.slack.webhook_label}; Discord uses {label:integrations.discord.webhook_label}. In both cards the owner pastes the incoming-webhook address created inside that product, and the backend only accepts addresses from the matching Slack or Discord incoming-webhook host family. '
      + 'Both Slack and Discord also use the shared notification actions: the message can include submission data, hidden fields, links, counters, and field mentions. '
      + 'Telegram is different: it does not ask for a pasted webhook address. The card asks for {ui:client/components/open/integrations/TelegramIntegration.vue|בחירת חשבון Telegram} if a Telegram provider is already connected, or {ui:client/components/open/integrations/TelegramIntegration.vue|חיבור חשבון Telegram} to open user connections; delivery uses the connected chat through the configured Telegram bot.',
    gates: [
      {
        feature: 'pro_integrations',
        closed: 'Slack, Discord, and Telegram come with Basic and above. On a lower plan the cards show a ProTag or upgrade notice and saving/running is blocked.',
      },
    ],
    extras: [
      {
        deployment: 'telegram',
        open: 'Telegram also needs the installation Telegram bot switch to be on; when it is on, the connected Telegram account flow can deliver through the bot.',
        closed: 'Telegram is not available on this installation because the Telegram bot switch is off. Slack and Discord are unaffected by that Telegram deployment switch.',
      },
    ],
    location: {
      labelKeys: [
        'integrations.slack.webhook_label',
        'integrations.discord.webhook_label',
        'integrations.slack.actions_title',
        'integrations.discord.actions_title',
      ],
      files: [
        'client/components/open/integrations/SlackIntegration.vue',
        'client/components/open/integrations/DiscordIntegration.vue',
        'client/components/open/integrations/TelegramIntegration.vue',
        'api/app/Integrations/Handlers/SlackIntegration.php',
        'api/app/Integrations/Handlers/DiscordIntegration.php',
        'api/app/Integrations/Handlers/TelegramIntegration.php',
      ],
    },
    see: [],
  },
  {
    id: 'webhook',
    area: 'integrations',
    summary: {
      en: 'The generic Webhook integration posts each matching response as JSON to a public secure endpoint, with optional signatures, custom headers, retries, and event history.',
      he: 'אינטגרציית Webhook כללית שולחת כל תגובה מתאימה כ-JSON לכתובת ציבורית מאובטחת, עם חתימה, כותרות, ניסיונות חוזרים והיסטוריה.',
    },
    asks: {
      he: [
        'אפשר לשלוח את התגובות ל-webhook שלי',
        'לשלוח כל תגובה לשרת שלנו',
        'איך מחברים את הטופס למערכת שלנו דרך API',
        'איך שולחים תגובה לכתובת Webhook',
        'איזה JSON הוובהוק שולח',
        'אפשר להוסיף סוד חתימה לוובהוק',
        'כמה פעמים הוובהוק מנסה שוב',
        'למה כתובת פנימית לא נשמרת',
        'איפה רואים כישלונות Webhook',
      ],
      en: [
        'send submissions to a webhook',
        'what JSON does the webhook send',
        'add a webhook signing secret',
        'webhook retries',
        'why is my internal URL rejected',
      ],
    },
    keywords: {
      he: ['Webhook', 'וובהוק', 'JSON', 'חתימה', 'HMAC', 'כותרות', 'POST', 'ניסיונות', 'שרת', 'המערכת שלנו', 'endpoint'],
      en: ['webhook', 'json', 'post', 'hmac', 'signature', 'headers', 'retry', 'public endpoint'],
    },
    // WebhookIntegration.php signs X-Formy-Signature as t=<timestamp>,v1=<HMAC-SHA256(timestamp.payload)> and retries are in DeliverWebhookJob.
    knowledge:
      'The generic webhook card asks for {ui:client/components/open/integrations/WebhookIntegration.vue|כתובת ה-Webhook}. Every matching response is sent as a POST with JSON in the same payload family used by automation cards: form id/title/slug, submission id, a deprecated name-keyed submission block, the field-id-keyed data block with values/names/types, optional edit link, attribution, and optional PDF payload when the form is configured to include PDFs in webhooks. '
      + 'The address must be a valid public secure URL: no plain HTTP, no embedded credentials, and no private, reserved, unresolved, or localhost target by default. '
      + '{ui:client/components/open/integrations/WebhookIntegration.vue|הגדרות מתקדמות} can add {ui:client/components/open/integrations/WebhookIntegration.vue|סוד ה-Webhook}, which produces X-Formy-Signature as an HMAC-SHA256 timestamped signature and also keeps the legacy X-Webhook-Signature body signature. {ui:client/components/open/integrations/WebhookIntegration.vue|כותרות מותאמות} allows up to 10 custom headers, but protected headers cannot be overridden. '
      + 'A failed delivery retries on a schedule of about now, 30 seconds, 2 minutes, 10 minutes, 1 hour, 4 hours, 12 hours, and 24 hours for receiver outages, rate limiting, timeouts, unresolved hosts, or server errors. Failures and skips appear under {label:integrations.card.events}.',
    location: {
      labelKeys: [
        'integrations.card.events',
        'integrations.events.status_error',
        'integrations.events.messages.error_after_retries',
      ],
      files: [
        'client/components/open/integrations/WebhookIntegration.vue',
        'client/components/open/integrations/components/IntegrationEventsModal.vue',
        'api/app/Integrations/Handlers/WebhookIntegration.php',
        'api/app/Service/Security/PublicWebhookUrl.php',
        'api/app/Jobs/Integrations/DeliverWebhookJob.php',
      ],
    },
    see: [],
  },
  {
    id: 'automation-platforms',
    area: 'integrations',
    summary: {
      en: 'Zapier, n8n, Activepieces, Albato and Pabbly receive responses through Formy\'s generic webhook card: the owner pastes the platform\'s incoming-webhook address into it. A self-hosted n8n or Activepieces can also install Formy\'s own node or piece from npm.',
      he: 'Zapier, n8n, Activepieces, Albato ו-Pabbly מקבלים תגובות דרך כרטיס ה-Webhook הכללי של Formy: מדביקים בו את כתובת ה-webhook הנכנס של הכלי. בהתקנה עצמית של n8n או של Activepieces אפשר גם להתקין מ-npm את הרכיב של Formy.',
    },
    asks: {
      he: [
        'איזה כלי אוטומציה קיימים חוץ מ-Make',
        'איך מחברים Zapier',
        'האם n8n הוא אינטגרציה פנימית',
        'האם יש ל-Formy רכיב ל-n8n',
        'איך מתקינים את Formy ב-Activepieces',
        'מה עושים עם Activepieces Albato או Pabbly',
        'האם צריך טוקן API לזאפייר',
        'למה Zapier לא מופיע',
      ],
      en: [
        'which automation platforms are available',
        'how does Zapier connect',
        'is n8n native',
        'is there a Formy node for n8n',
        'install the Formy piece in Activepieces',
        'Activepieces Albato Pabbly connection',
        'why is Zapier missing',
      ],
    },
    keywords: {
      he: ['Zapier', 'זאפייר', 'n8n', 'Activepieces', 'Albato', 'Pabbly', 'אוטומציה', 'API token', 'npm'],
      en: ['zapier', 'n8n', 'activepieces', 'albato', 'pabbly', 'automation', 'external app', 'api token', 'n8n-nodes-formy', 'piece-formy', 'community node', 'npm'],
    },
    // The editor's catalogue shows no card for n8n or Activepieces
    // (`catalog: false` in client/data/forms/integrations.json) and none for
    // Albato or Pabbly. The generic webhook card (WebhookIntegration.php) is what
    // posts a response to any public https address, which every one of them can
    // receive. Formy's own n8n node and Activepieces piece (integrations/n8n,
    // integrations/activepieces) were published on npm on 2026-10-24; neither
    // platform lists them yet (docs/marketplaces/n8n-activepieces.md).
    knowledge:
      'Zapier, n8n, Activepieces, Albato and Pabbly have no Formy settings screen of their own. '
      + 'Formy publishes its own node for n8n (the npm package n8n-nodes-formy) and piece for Activepieces (the npm package @formy-il/piece-formy). On a self-hosted n8n, the node is installed from n8n\'s Settings › Community Nodes › Install; on a self-hosted Activepieces, a platform admin installs the piece from Platform Admin › Catalogue › Pieces › Install Piece, choosing NPM Registry. '
      + 'Neither platform lists them yet: n8n Cloud offers a community node only after n8n has verified it, which it has not done for this one, and Activepieces\' own pieces directory does not include the piece. Formy has checked the piece only on a self-hosted Activepieces. So never tell an n8n Cloud or Activepieces Cloud owner they can install them, and never send an owner to search those catalogues for Formy. Zapier, Albato and Pabbly have no Formy app an owner can install. '
      + 'The route that works with any of them is Formy\'s generic webhook card: in the platform, start the automation with its incoming-webhook trigger, copy the public https address it gives, paste it into the webhook card\'s {ui:client/components/open/integrations/WebhookIntegration.vue|כתובת ה-Webhook}, save, and submit one test response so there is a sample to map. '
      + 'Do not tell an owner what a platform\'s plans include or what they cost: whether its webhook trigger is available on their plan is for the owner to check in that platform. '
      + 'Each completed response then arrives as JSON keyed by the field identifiers — the same shape Make receives. Make has its own card and walkthrough.',
    location: {
      labelKeys: [
        'forms.automation.token_link',
        'integrations.card.edit_in',
      ],
      files: [
        'api/resources/data/forms/integrations.json',
        'api/routes/api-external.php',
        'api/app/Integrations/External/AutomationWebhookSubscription.php',
        'api/app/Integrations/Handlers/ExternalAutomationIntegration.php',
        'client/components/open/integrations/components/IntegrationListOption.vue',
        'client/data/forms/integrations.json',
        'integrations/n8n/README.md',
        'integrations/activepieces/README.md',
      ],
    },
    see: ['webhook'],
  },
  {
    id: 'google-sheets',
    area: 'integrations',
    summary: {
      en: 'Google Sheets connects with Google sign-in, then creates or selects a spreadsheet and writes new responses in the row layout chosen at setup.',
      he: 'Google Sheets מתחבר דרך חשבון Google, יוצר או בוחר גיליון, ושומר תגובות חדשות במבנה השורות שנבחר בזמן ההגדרה.',
    },
    asks: {
      he: [
        'איך מחברים את הטופס לגוגל שיטס',
        'אפשר לבחור גיליון קיים',
        'איך יוצרים גיליון חדש לתגובות',
        'מה קורה לקבצים שמועלים בטופס בשיטס',
        'אפשר לשנות אחר כך קובץ או לשונית',
        'למה Google Sheets לא זמין',
      ],
      en: [
        'connect the form to Google Sheets',
        'choose an existing spreadsheet',
        'create a new spreadsheet for responses',
        'what happens to uploaded files in Sheets',
        'can I change the sheet later',
      ],
    },
    keywords: {
      he: ['Google Sheets', 'גוגל שיטס', 'גיליון', 'לשונית', 'קובץ', 'שורה לכל תגובה', 'קישורים לקבצים'],
      en: ['google sheets', 'spreadsheet', 'sheet', 'tab', 'row layout', 'file links', 'google account'],
    },
    // GoogleSheetsIntegration.vue locks account/spreadsheet/tab/row mode after creation; SheetsAttachmentLinks manages uploaded-file links.
    knowledge:
      'Google Sheets is added from the integrations tab and starts with {label:integrations.google_sheets.account_label}. After Google sign-in, choose {label:integrations.google_sheets.destination_label}: {label:integrations.google_sheets.destination_new} or {label:integrations.google_sheets.destination_existing}. For an existing spreadsheet, choose or browse a file and then choose {label:integrations.google_sheets.tab_label}; a new tab is the recommended default. '
      + 'The row layout is chosen during setup under {label:integrations.google_sheets.row_mode_label}: {label:integrations.google_sheets.row_mode_submission} or, when the form has a repeatable group, {label:integrations.google_sheets.row_mode_items}. After the connection exists, {label:integrations.google_sheets.locked_help}: account, spreadsheet, tab, and row layout are fixed; create another connection to use another destination or layout. '
      + 'Uploaded files do not become file bytes inside the spreadsheet. {label:integrations.google_sheets.file_links_title} decides whether file columns link to the Formy file, a Google Drive file, or the Drive folder, and Drive-based links require a matching active Google Drive connection selected in {label:integrations.google_sheets.drive_source_label}. Existing responses are not backfilled.',
    gates: [
      {
        deployment: 'google_sheets',
        closed: 'Google Sheets is not available because Google is not configured on this installation. This is a deployment/configuration gate, not a plan upsell.',
      },
    ],
    location: {
      labelKeys: [
        'integrations.google_sheets.account_label',
        'integrations.google_sheets.destination_label',
        'integrations.google_sheets.destination_new',
        'integrations.google_sheets.destination_existing',
        'integrations.google_sheets.row_mode_label',
        'integrations.google_sheets.file_links_title',
      ],
      files: [
        'client/components/open/integrations/GoogleSheetsIntegration.vue',
        'client/components/open/integrations/components/GoogleSheetsFileLinks.vue',
        'api/app/Integrations/Handlers/GoogleSheetsIntegration.php',
        'api/app/Service/Integrations/Sheets/SheetsAttachmentLinks.php',
      ],
    },
    see: ['item-rows', 'google-drive'],
  },
  {
    id: 'google-drive',
    area: 'integrations',
    summary: {
      en: 'Google Drive copies uploaded files into a Formy-created Drive folder, with Basic-and-above routing into subfolders named from form answers.',
      he: 'Google Drive מעתיק קבצים שהועלו לתיקייה ש-Formy יוצרת ב-Drive, ובבייסיק ומעלה ממיין לתת-תיקיות לפי תשובות בטופס.',
    },
    asks: {
      he: [
        'איך שומרים העלאות בגוגל דרייב',
        'אפשר לבחור תיקיית Drive קיימת',
        'איך יוצרים תיקיות משנה לפי שדות',
        'למה הקבצים נשמרים רק בתיקיית השורש',
        'איזה מסלול צריך לגוגל דרייב',
        'מה קורה אם אין קובץ בתגובה',
        'האם הקבצים נמחקים מהדרייב כשמוחקים תגובה',
        'האם ה-PDF של התגובה נשמר בדרייב',
      ],
      en: [
        'save uploaded files to Google Drive',
        'can I choose an existing Drive folder',
        'create subfolders by form fields',
        'why are files only in the root folder',
        'Google Drive plan requirement',
        'does deleting a response delete the file in Drive',
        'is the response PDF saved to Drive',
      ],
    },
    keywords: {
      he: ['Google Drive', 'גוגל דרייב', 'קבצים', 'תיקיית שורש', 'תיקיות משנה', 'העלאת קובץ'],
      en: ['google drive', 'files', 'uploads', 'root folder', 'subfolders', 'folder routing'],
    },
    // docs/features/google-drive.mdx confirms drive.file scope and no existing-folder picker; handler withholds routing after downgrade.
    knowledge:
      'Google Drive stores files collected by the form in the owner\'s Drive. Add the Google Drive card, choose {label:integrations.google_drive.account}, and optionally set {label:integrations.google_drive.root_folder}; if it is blank, the form title is used. Formy creates this root folder because the integration uses limited Drive access and does not offer an existing-folder picker. '
      + 'The integration only does work for responses that actually carry an uploaded file, signature file, or URL field configured for uploads. If the form has no file-collecting field, the card warns with {label:integrations.google_drive.needs_file_field_title}; if all file fields are optional, a submission without files is skipped rather than failed. '
      + '{label:integrations.google_drive.folder_path} builds subfolders from form fields, for example institution/year; empty answers become a safe placeholder, slash characters inside answers do not create extra levels, and the path is capped to keep folder names usable. Without routing, files still arrive in the root folder. '
      + 'Only uploaded files and drawn signature images are copied: the answers and the response PDF are not. Formy never deletes or changes anything in Drive, so deleting a response, a form or old responses in Formy leaves the Drive copies, and a response edited with different answers is sent again as new copies. Responses that arrived before the connection was saved are not copied. A Google Sheets connection on the same form can make its file links open the Drive copy or its folder, in {label:integrations.google_sheets.file_links_title}.',
    gates: [
      {
        deployment: 'google_drive',
        closed: 'Google Drive is not available because Drive/Google integration is not switched on for this installation. This is not a plan upsell.',
      },
      {
        feature: 'file_upload',
        closed: 'Google Drive delivery follows the file-upload feature, which starts on Lite and above. On Free the form cannot collect uploaded files, so the Drive card is not usable.',
      },
    ],
    extras: [
      {
        feature: 'drive_folder_routing',
        open: 'This workspace can use {label:integrations.google_drive.folder_path}: each upload can be copied under subfolders built from field values.',
        closed: 'This workspace can still save files to Drive, but {label:integrations.google_drive.folder_path_upgrade}',
      },
    ],
    location: {
      labelKeys: [
        'integrations.google_drive.account',
        'integrations.google_drive.root_folder',
        'integrations.google_drive.root_folder_help',
        'integrations.google_drive.folder_path',
        'integrations.google_drive.folder_path_upgrade',
        'integrations.google_drive.needs_file_field_title',
      ],
      files: [
        'client/components/open/integrations/GoogleDriveIntegration.vue',
        'api/app/Integrations/Handlers/GoogleDriveIntegration.php',
        'docs/features/google-drive.mdx',
      ],
    },
    docs: 'features/google-drive',
    see: ['google-sheets'],
  },
  {
    id: 'monday-via-make',
    area: 'integrations',
    summary: {
      en: 'monday.com has no native Formy integration; the shipped guide routes every response through a Make scenario that creates one board item.',
      he: 'ל-monday.com אין אינטגרציה מובנית ב-Formy; המדריך הקיים מעביר כל תגובה דרך תרחיש Make שיוצר פריט אחד בלוח.',
    },
    asks: {
      he: [
        'איך מחברים טופס ל monday',
        'יש אינטגרציה מובנית למאנדיי',
        'איך כל תגובה תהפוך לפריט בלוח',
        'אפשר לשלוח PDF חתום ל monday',
        'יש תרחיש מוכן ל-Make בשביל monday',
        'איך ממפים שדות מ-Formy ל-monday',
      ],
      en: [
        'connect a form to monday.com',
        'is there a native monday integration',
        'create a monday board item for each response',
        'send signed PDF to monday',
        'Make blueprint for monday',
      ],
    },
    keywords: {
      he: ['monday', 'monday.com', 'מאנדיי', 'Make', 'פריט', 'לוח', 'PDF חתום', 'blueprint'],
      en: ['monday', 'monday.com', 'make', 'board item', 'blueprint', 'signed pdf', 'item'],
    },
    // MondayIntegrationBody.vue is a bundled guide page and says there is no native monday.com app; meta.he.js marks it unlisted, so the blueprint is not advertised here.
    knowledge:
      'There is no native monday.com integration card or backend handler in Formy. The bundled monday.com guide uses Make: each Formy response reaches a Make custom webhook, and the Make scenario creates one item in the selected monday.com board/group. '
      + 'The guide steps are: create or import the scenario in Make, create a Custom webhook and copy its hook address, paste that address into Formy\'s Make card field {ui:client/components/open/integrations/MakeIntegration.vue|כתובת ה-Webhook מ-Make}, optionally enable response-PDF links before testing, send a test response so Make has a sample of Formy\'s payload fields, connect monday.com in Make using the monday.com API token, choose the board/group, map Formy data values to monday.com columns, test with Run once, then switch the scenario on. '
      + 'For signed PDFs, Formy sends a pdf_url only when the form PDF settings include webhook links; the guide maps that value to a monday.com link column or downloads it in Make and uploads it to a file column.',
    location: {
      labelKeys: [
        'forms.automation.token_link',
      ],
      files: [
        'client/components/pages/integrations/MondayIntegrationBody.vue',
        'client/pages/integrations/[slug].vue',
        'client/components/open/integrations/MakeIntegration.vue',
        'api/resources/data/forms/integrations.json',
      ],
    },
    see: ['automation-platforms', 'webhook'],
  },
  {
    id: 'morning-invoices',
    area: 'integrations',
    summary: {
      en: 'Morning issues supported fiscal documents from completed submissions that match the form integration settings; issued documents cannot be edited or deleted by Formy.',
      he: 'Morning מפיקה מסמכים חשבונאיים נתמכים מתגובות שהושלמו ועומדות בהגדרות האינטגרציה; Formy לא יכולה לערוך או למחוק מסמך שהופק.',
    },
    asks: {
      he: [
        'איך מחברים חשבונית ירוקה',
        'מתי מופקת חשבונית במורנינג',
        'אפשר לבטל מסמך שהופק',
        'איפה בוחרים חשבון מורנינג בטופס',
        'איזה מסלול צריך בשביל Morning',
        'האם Morning מחכה לסבב חתימות',
      ],
      en: [
        'connect Morning green invoice',
        'when is a Morning document issued',
        'can Formy cancel an issued document',
        'where do I choose the Morning account',
        'Morning plan requirement',
      ],
    },
    keywords: {
      he: ['Morning', 'מורנינג', 'חשבונית ירוקה', 'חשבונית', 'מסמך', 'מע״מ', 'רואה חשבון'],
      en: ['morning', 'green invoice', 'invoice', 'tax invoice', 'document', 'vat', 'accountant'],
    },
    // MorningIntegration.php is configuration-only; docs/morning-integration-admin-guide-he.md states it runs after completed submissions and cannot edit/delete issued documents.
    // Customers connect by approval email from Morning once the production partner code and customer switch are on (code deployed 2026-10-18, customers on from 2026-10-19).
    knowledge:
      'Morning is a dedicated document-issuance integration, not a generic notification. It is available from Basic and above when the Morning deployment is enabled. '
      + 'A workspace admin connects an existing paid Morning account from workspace settings → מורנינג, or from the Morning card inside a form. They enter the email used to sign in to Morning; if it is not their verified Formy login email, Formy first sends a 6-digit code to that address. Morning then sends an approval email; after approval the connection shows מחובר and the Morning business details, and מסמך לדוגמה opens a sample PDF with those details. Nothing is copied or pasted. '
      + 'The integration is configured from the form integrations tab in the Morning card. The first section is {ui:client/components/open/integrations/MorningIntegration.vue|חיבור למורנינג}, where an owner chooses {ui:client/components/open/integrations/MorningIntegration.vue|חשבון מורנינג}; workspace admins manage connections in workspace settings. '
      + 'The form settings choose {ui:client/components/open/integrations/MorningIntegration.vue|סוג מסמך}, VAT handling, client email/name mapping, one income line, currency/rate, optional Morning email delivery, remarks, and {ui:client/components/open/integrations/MorningIntegration.vue|תצוגה מקדימה}. Supported document types in the guide are price quote, proforma/deal invoice, and tax invoice; receipts and tax-invoice-receipts are not supported in this version. '
      + 'When active, every completed submission that matches the integration logic can issue a real document. It does not wait for a signing round, does not prove payment, and Formy cannot edit or delete a document after Morning issues it; a wrong fiscal document must be handled professionally outside Formy, for example with the accountant. Activation warns with {ui:client/components/open/integrations/MorningIntegration.vue|הפעלה מפיקה מסמכים אמיתיים}.',
    gates: [
      {
        deployment: 'morning',
        closed: 'Morning is not available for this workspace or installation. The card shows the unavailable state, not an upgrade path; buying a plan cannot enable a disabled Morning deployment.',
      },
      {
        feature: 'morning_integration',
        closed: 'Morning document issuance is included from Basic and above. On lower plans the Morning card shows {label:plan_limits.scenarios.morning_integration.title}; upgrading to Basic or higher lets a workspace admin start the Morning email-approval connection flow.',
      },
    ],
    location: {
      labelKeys: [
        'plan_limits.scenarios.morning_integration.title',
        'plan_limits.scenarios.morning_integration.description',
      ],
      files: [
        'client/components/open/integrations/MorningIntegration.vue',
        'client/components/workspaces/settings/Morning.vue',
        'api/app/Integrations/Handlers/MorningIntegration.php',
        'docs/morning-integration-admin-guide-he.md',
      ],
    },
    docs: 'morning-integration-admin-guide-he',
    see: [],
  },
]

export default integrationsCapabilities
