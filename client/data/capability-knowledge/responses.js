/**
 * @fileoverview Responses — viewing, editing, exporting and response analytics
 * knowledge for the form assistant. Labels are resolved by the manifest build.
 */
import { planFeatureFor } from '../../lib/plan/feature-gates.js'

export const responsesCapabilities = [
  {
    id: 'responses-view',
    area: 'responses',
    summary: {
      en: 'Owners read responses from the form page, search and filter them, open one for full details, edit it, or permanently delete it.',
      he: 'בעלי טופס קוראים תגובות במסך הטופס, מחפשים ומסננים אותן, פותחים תגובה מלאה, עורכים אותה או מוחקים לצמיתות.',
    },
    asks: {
      he: [
        'איפה אני רואה את התגובות',
        'איפה התשובות של מי שמילא',
        'איך רואים מי מילא את הטופס',
        'איפה רואים את התגובות לטופס',
        'איך מחפשים תגובה של לקוח',
        'איך פותחים תגובה מלאה',
        'אפשר לערוך תשובה שמישהו שלח',
        'איך מוחקים תגובה',
        'איך למחוק כמה תגובות ביחד',
        'משתמש לקריאה בלבד יכול לערוך תגובות?',
        'מחיקה של תגובה ניתנת לשחזור?',
        'קיבלתי מייל שמישהו מילא את הטופס, איפה אני רואה את כל התגובה',
        'איך מגיעים מהמייל לתגובה במערכת',
      ],
      en: [
        'where do I see form responses',
        'how do I search responses',
        'open one full response',
        'can I edit a submitted response',
        'delete one or multiple responses',
        'can read only members edit responses',
        'open the response from the notification email',
      ],
    },
    keywords: {
      he: ['תגובות', 'תשובות', 'הגשות', 'טבלת תגובות', 'חיפוש תגובות', 'עריכת תגובה', 'מחיקת תגובה', 'שחזור תגובה', 'מילאו', 'מי מילא', 'רשימת תגובות'],
      en: ['responses', 'submissions', 'answers', 'response table', 'search submissions', 'edit response', 'delete response', 'restore response'],
    },
    // FormSidebar.vue keeps the legacy hard-coded side label; show.vue uses translated form-page tabs.
    knowledge:
      'From a form page, open {label:forms.show.nav.submissions}. '
      + 'The responses surface has {label:forms.submissions.search_placeholder}, a status filter when partial responses are relevant, {label:forms.submissions.refresh}, {label:forms.submissions.fullscreen}, {label:forms.submissions.fields.button}, and two views: {label:forms.submissions.views.overview} and {label:forms.submissions.views.table}. '
      + 'Click a row or {label:forms.submissions.actions.view} to open {label:forms.submissions.view_title}; the detail panel always shows all response fields, not just the visible table columns, and has its own field search. '
      + 'The new-response email links straight to that response: when it goes to a member of the form\'s workspace it has a button, {ui:api/resources/lang/he/messages.php|צפייה בתגובה והורדת PDF} (or {ui:api/resources/lang/he/messages.php|צפייה בתגובה ב-Formy} when the PDF is already attached), that opens this response\'s {label:forms.submissions.view_title} after sign-in, even when it is no longer on the first page of responses. Copies sent to respondents and emails to addresses outside the workspace have no such button. '
      + 'Writable workspace members can use {label:forms.submissions.actions.edit} from the row menu or detail panel to change an owner-side response. Read-only workspace members can view and export but cannot edit or delete. '
      + 'Use {label:forms.submissions.actions.delete} for one response, or select rows and use the bulk-delete action in the selection bar. Both confirmations say the action is not reversible: the response and its stored files are deleted permanently. Trashed forms can be restored elsewhere, but deleted responses do not have a restore screen.',
    location: {
      labelKeys: [
        'forms.show.nav.submissions',
        'forms.submissions.search_placeholder',
        'forms.submissions.refresh',
        'forms.submissions.fullscreen',
        'forms.submissions.fields.button',
        'forms.submissions.views.overview',
        'forms.submissions.views.table',
        'forms.submissions.actions.view',
        'forms.submissions.actions.edit',
        'forms.submissions.actions.delete',
        'forms.submissions.delete_selected',
        'forms.submissions.view_title',
      ],
      files: [
        'client/pages/forms/[slug]/show.vue',
        'client/components/layouts/FormSidebar.vue',
        'client/components/open/tables/OpenTable.vue',
        'client/components/open/components/ViewSubmissionModal.vue',
        'client/components/open/components/EditSubmissionModal.vue',
        'client/components/open/components/RecordOperations.vue',
        'api/app/Policies/FormPolicy.php',
        'api/app/Policies/FormSubmissionPolicy.php',
        'api/app/Service/Forms/DeleteFormSubmission.php',
        'api/app/Notifications/Forms/FormEmailNotification.php',
        'api/resources/views/mail/form/email-notification.blade.php',
      ],
    },
    see: ['responses-export', 'partial-submissions', 'editable-submissions', 'response-summary'],
  },
  {
    id: 'responses-export',
    area: 'responses',
    summary: {
      en: 'The responses export dialog downloads all, filtered, selected, or one response as XLSX, CSV, JSON, PDF ZIP, or an uploaded-files ZIP.',
      he: 'חלון ייצוא התגובות מוריד את כל התגובות, המסוננות, הנבחרות או תגובה אחת כ־XLSX, CSV, JSON, ZIP של PDF או ZIP קבצים.',
    },
    asks: {
      he: [
        'איך מייצאים תגובות לאקסל',
        'אפשר להוריד CSV של התגובות',
        'איך מייצאים רק תגובות מסוננות',
        'אפשר לבחור איזה שדות יהיו בייצוא',
        'איך מורידים את הקבצים שהעלו בטופס',
        'אפשר לייצא שורה לכל פריט ברשימת פריטים',
        'PDF לכל התגובות יוצא כקובץ אחד?',
      ],
      en: [
        'export responses to Excel',
        'download responses as CSV or JSON',
        'export selected or filtered responses',
        'choose fields for export',
        'download uploaded files as zip',
        'one row per repeater item',
      ],
    },
    keywords: {
      he: ['ייצוא', 'אקסל', 'Excel', 'CSV', 'JSON', 'PDF', 'ZIP', 'קבצים שהועלו', 'עמודות', 'שדות לייצוא', 'רשימת פריטים'],
      en: ['export', 'xlsx', 'excel', 'csv', 'json', 'pdf zip', 'attachments zip', 'uploaded files', 'columns', 'fields', 'repeater'],
    },
    // FormSubmissionExportRequest caps submissionIds and restricts per-item rows to csv/xlsx.
    knowledge:
      'Use {label:editor.export.button} from the responses table, the selection bar, or a single response panel. The dialog is {label:editor.export.title} for many responses and {label:editor.export.single_title} for one. '
      + '{label:editor.export.scope} can be {label:editor.export.scope_all}, {label:editor.export.scope_filtered}, {label:editor.export.scope_selected}, or {label:editor.export.scope_one} when opened from one response. '
      + '{label:editor.export.format} offers {label:editor.export.formats.xlsx}, {label:editor.export.formats.csv}, {label:editor.export.formats.json}, {label:editor.export.formats.pdf_zip} for many response PDFs in one ZIP, and {label:editor.export.formats.attachments_zip} when the form has uploaded files, signatures, or URL-upload fields. A single response also offers {label:editor.export.formats.pdf}. '
      + 'For XLSX, CSV and JSON, {label:editor.export.columns_summary} can include {label:editor.export.columns_all}, {label:editor.export.columns_visible}, or {label:editor.export.columns_custom}. The default includes active answer fields and {label:editor.export.created_at}; when partial responses are enabled it can also include {label:editor.export.status}. '
      + '{label:editor.export.formats.attachments_zip} contains actual uploaded files, not a spreadsheet of links, and ignores table-column selection. '
      + 'If the form has a live repeatable group, XLSX and CSV show {label:editor.export.rows_summary}: {label:editor.export.rows_response} or a per-item option for that group. JSON, PDF ZIP and uploaded-files ZIP do not support per-item rows. Selected-response exports accept up to 10,000 selected IDs; bulk delete is a different action and is capped at 500 selected responses. '
      + 'Every XLSX, CSV and JSON export starts with an id column holding the response\'s short encoded reference, which is also that response\'s folder name inside both ZIPs (it is not the number the table shows). The CSV is UTF-8 with a byte order mark, so Excel opens Hebrew correctly; the XLSX sheet is right-to-left with frozen, filterable headings, number, rating, scale and slider answers are number cells, and phone numbers or values with a leading zero stay text. A phone field with the country picker saves the number with +972 and without its leading zero, so a CSV opened in Excel by double-click shows a mobile number in scientific notation; the XLSX keeps it as text, or the CSV can be imported with that column as Text. The submission date column is written in UTC, while the responses table shows the viewer\'s local time. '
      + 'Up to 1,000 matching responses download at once; more, and every ZIP, are prepared in the background with a progress bar while the owner stays on the page, and nothing is emailed. XLSX is capped at 250,000 cells including the heading row and fails rather than truncating; CSV and JSON have no cell cap. File links inside spreadsheets expire according to the workspace setting {label:workspaces.settings.external_file_links.title}, 24 hours by default. IP addresses are never exported.',
    location: {
      labelKeys: [
        'editor.export.button',
        'editor.export.title',
        'editor.export.single_title',
        'editor.export.scope',
        'editor.export.scope_all',
        'editor.export.scope_filtered',
        'editor.export.scope_selected',
        'editor.export.scope_one',
        'editor.export.format',
        'editor.export.formats.xlsx',
        'editor.export.formats.csv',
        'editor.export.formats.json',
        'editor.export.formats.pdf',
        'editor.export.formats.pdf_zip',
        'editor.export.formats.attachments_zip',
        'editor.export.columns_summary',
        'editor.export.columns_all',
        'editor.export.columns_visible',
        'editor.export.columns_custom',
        'editor.export.rows_summary',
        'editor.export.rows_response',
        'editor.export.rows_items',
      ],
      files: [
        'client/components/open/forms/FormExportModal.vue',
        'client/lib/forms/submissionExport.js',
        'client/composables/useSubmissionExport.js',
        'api/app/Http/Requests/FormSubmissionExportRequest.php',
        'api/app/Http/Controllers/Forms/FormSubmissionController.php',
        'api/app/Service/Forms/SubmissionArchiveWriter.php',
      ],
    },
    see: ['responses-view', 'response-pdf', 'partial-submissions'],
  },
  {
    id: 'response-pdf',
    area: 'responses',
    summary: {
      en: 'Formy can produce a PDF for each response, download one response as PDF, attach PDFs to emails or automations, and show a download button after submission.',
      he: 'Formy יכולה ליצור PDF לכל תגובה, להוריד תגובה אחת כ־PDF, לצרף PDF לאימיילים או לאוטומציות ולהציג כפתור הורדה אחרי השליחה.',
    },
    asks: {
      he: [
        'איך מורידים PDF של תגובה',
        'אפשר ליצור PDF לכל תגובה',
        'איך מצרפים PDF להתראות אימייל',
        'אפשר שהמשיב יוריד PDF אחרי השליחה',
        'אפשר לצרף שדות מוסתרים ל-PDF',
        'איך שולחים PDF לאוטומציה',
        'למה אין PDF לתגובה',
        'קיבלתי מייל שהלקוח מילא, איך שומרים את הטופס המלא כ-PDF',
      ],
      en: [
        'download a response as PDF',
        'create a PDF for every response',
        'attach response PDF to email notifications',
        'show PDF download on thank you page',
        'include hidden fields in response PDF',
        'save a filled form as PDF from the notification email',
      ],
    },
    keywords: {
      he: ['PDF', 'פי די אף', 'קובץ תגובה', 'הורדת PDF', 'עמוד תודה', 'צירוף לאימייל', 'אוטומציות', 'שדות מוסתרים'],
      en: ['pdf', 'response pdf', 'submission pdf', 'download pdf', 'thank you page', 'email attachment', 'webhooks', 'hidden fields'],
    },
    gates: [
      {
        deployment: 'pdf',
        closed: 'Response PDFs are not produced on this installation or workspace. The {label:editor.form_settings.pdf.title} settings may be visible, but server-produced response PDFs, PDF ZIP exports, email attachments, thank-you-page PDF downloads and automation PDF attachments are unavailable until the PDF deployment switch is enabled.',
      },
    ],
    // FormSubmissionSettings.vue shows the panel unconditionally; controllers still stop server PDF when config('pdf.enabled') is off.
    knowledge:
      'For one response, open {label:forms.submissions.view_title} or the row action {label:forms.submissions.actions.export}; the export dialog defaults to {label:editor.export.formats.pdf}. If server rendering cannot return a PDF, the client can fall back to the browser print flow for that one response. '
      + 'The quickest way there is the new-response email: for members of the form\'s workspace it has the button {ui:api/resources/lang/he/messages.php|צפייה בתגובה והורדת PDF}, which opens that response in Formy; there {label:editor.export.button} opens the export dialog with {label:editor.export.formats.pdf} already selected, and {label:editor.export.action_one} downloads it. When the PDF was too large to attach, the email\'s download link expires, and the same response in Formy stays the way to the PDF. '
      + 'For many responses, choose {label:editor.export.formats.pdf_zip}; it creates one response PDF per response inside a ZIP, not one combined PDF. '
      + 'Form-level PDF delivery is configured in the editor: {label:editor.settings_button}, the {label:editor.form_settings.submission.title} tab, then {label:editor.form_settings.pdf.title}. Turn on {label:editor.form_settings.pdf.enable} to create a PDF for each new response. '
      + 'The same section controls {label:editor.form_settings.pdf.attach_to_emails}, {label:editor.form_settings.pdf.show_on_thank_you}, {label:editor.form_settings.pdf.include_hidden_fields}, and {label:editor.form_settings.pdf.webhooks}. '
      + '{label:editor.form_settings.pdf.attach_to_emails} attaches the PDF only to email notifications the form actually sends; when there are no email notifications, the panel shows {label:editor.form_settings.pdf.no_notifications_title}. '
      + '{label:editor.form_settings.pdf.include_hidden_fields} is off by default because hidden fields may contain internal values the respondent never saw. {label:editor.form_settings.pdf.webhooks} can be {label:editor.form_settings.pdf.webhooks_off}, {label:editor.form_settings.pdf.webhooks_url}, or {label:editor.form_settings.pdf.webhooks_url_base64}.',
    location: {
      labelKeys: [
        'forms.submissions.view_title',
        'forms.submissions.actions.export',
        'editor.export.formats.pdf',
        'editor.export.formats.pdf_zip',
        'editor.settings_button',
        'editor.form_settings.submission.title',
        'editor.form_settings.pdf.title',
        'editor.form_settings.pdf.enable',
        'editor.form_settings.pdf.attach_to_emails',
        'editor.form_settings.pdf.show_on_thank_you',
        'editor.form_settings.pdf.include_hidden_fields',
        'editor.form_settings.pdf.webhooks',
        'editor.form_settings.pdf.no_notifications_title',
      ],
      files: [
        'client/components/open/forms/FormExportModal.vue',
        'client/composables/useSubmissionPdf.js',
        'api/resources/views/mail/form/email-notification.blade.php',
        'client/components/open/forms/components/form-components/FormSubmissionSettings.vue',
        'client/lib/forms/pdfSettings.js',
        'api/config/pdf.php',
        'api/app/Http/Controllers/Forms/FormSubmissionController.php',
        'api/app/Service/Forms/SubmissionArchiveWriter.php',
      ],
    },
    see: ['responses-export', 'responses-view'],
  },
  {
    id: 'editable-submissions',
    area: 'responses',
    summary: {
      en: 'Editable submissions let respondents reopen their own response from a unique edit link; it is separate from owner-side editing in the dashboard.',
      he: 'תגובות ניתנות לעריכה מאפשרות למשיבים לפתוח מחדש את התגובה שלהם דרך קישור ייחודי; זה נפרד מעריכת בעלים בדשבורד.',
    },
    asks: {
      he: [
        'אפשר שהלקוח יערוך את מה ששלח',
        'הלקוח רוצה לתקן את מה שמילא אחרי השליחה',
        'איך המשיב מעדכן את התשובות שלו',
        'איך נותנים למשיבים לערוך את התגובה שלהם',
        'אפשר לשלוח למישהו קישור לעריכת תגובה',
        'איך משנים את הטקסט של כפתור עריכת תגובה',
        'למה אני רואה שדרוג בעריכת תגובות',
        'האם בעל הטופס יכול לערוך תגובות בלי ההגדרה הזו',
        'איך מפעילים תגובות ניתנות לעריכה',
      ],
      en: [
        'let respondents edit their own response',
        'share an edit link for a submission',
        'change the edit response button text',
        'editable submissions upgrade notice',
        'owner editing versus respondent editing',
      ],
    },
    keywords: {
      he: ['עריכת תגובות', 'תגובה ניתנת לעריכה', 'קישור עריכה', 'עריכה עצמית', 'משיב עורך', 'טקסט כפתור עריכה', 'יערוך', 'לתקן תשובה', 'לעדכן תגובה'],
      en: ['editable submissions', 'edit link', 'respondent edit', 'self edit', 'edit response button'],
    },
    gates: [
      {
        feature: 'editable_submissions',
        closed: 'This owner plan does not include respondent-side editable submissions. The feature comes with the Basic plan and above; on this plan the {label:editor.form_settings.submission.editable_submissions} setting shows an upgrade notice instead of enabling respondent edit links.',
      },
    ],
    // EditSubmissionModal.vue can copy edit links, but owner editing is governed by FormSubmissionPolicy, not this feature.
    knowledge:
      'Respondent-side editing is configured in the editor under {label:editor.settings_button}, the {label:editor.form_settings.submission.title} tab, the {label:editor.form_settings.submission.editable_submissions} section. Turn on {label:editor.form_settings.submission.enable_editable}; then set {label:editor.form_settings.submission.editable_button_text}. '
      + 'This lets respondents update their own response through a unique edit link. It is not the same as owner-side editing: writable workspace members can still use {label:forms.submissions.actions.edit} from the responses table or {label:forms.submissions.view_title} panel when the workspace is not read-only. '
      + 'In the owner edit modal, the copy-link action is also gated by editable submissions. Read-only workspace members do not get owner edit controls. '
      + 'The edit link works for whoever holds it, without signing in. A response with protected signature evidence cannot be edited by anyone, the owner included. A document sent for signature is locked while its round runs and stays locked once anyone in it has approved or signed; the owner can edit it again only when someone asked for changes or the round was cancelled before anyone acted. There is no version history of earlier answers. When an edit changes a completed response, a webhook receives it with the header X-Formy-Event set to form.submission.updated. '
      + 'An edit link exists only once a response was sent; to let a respondent stop partway and finish later, the separate {label:editor.form_settings.submission.save_for_later} switch emails them a link to their draft.',
    location: {
      labelKeys: [
        'editor.settings_button',
        'editor.form_settings.submission.title',
        'editor.form_settings.submission.editable_submissions',
        'editor.form_settings.submission.enable_editable',
        'editor.form_settings.submission.editable_button_text',
        'forms.submissions.actions.edit',
        'forms.submissions.view_title',
      ],
      files: [
        'client/components/open/forms/components/form-components/FormSubmissionSettings.vue',
        'client/components/open/components/EditSubmissionModal.vue',
        'client/components/open/tables/OpenTable.vue',
        'api/config/plans.php',
        'api/app/Policies/FormSubmissionPolicy.php',
      ],
    },
    see: ['responses-view', 'save-and-continue'],
  },
  // Form::offersSaveForLater() decides it live on every request (the switch, the protected preset, update-existing-record,
  // protected evidence, the plan); ResumeLinks mails the link and stores only its hash; config formy.save_for_later holds
  // the 30 days and the rate limits; the client shows the action only on a long form (save-for-later.js isLongForm).
  {
    id: 'save-and-continue',
    area: 'responses',
    summary: {
      en: 'Save and continue later lets a respondent save a long form partway through and get an emailed link that reopens it on any device, with their answers and the step they were on.',
      he: 'שמירה והמשך אחר כך מאפשרת למשיב לשמור טופס ארוך באמצע ולקבל במייל קישור שפותח אותו בכל מכשיר, עם מה שמילא ובשלב שבו עצר.',
    },
    asks: {
      he: [
        'איך המשיב יכול לשמור ולהמשיך אחר כך',
        'אפשר לשלוח למשיב קישור להמשך המילוי במייל',
        'המשיב רוצה להתחיל במחשב ולסיים בטלפון',
        'למה אין בטופס שלי כפתור שמירה והמשך',
        'איך מכבים את שמירה והמשך אחר כך',
        'הטופס ארוך, אפשר שימשיכו למלא מחר',
        'איפה אני רואה טיוטות שמשיבים שמרו',
        'למה המשיב צריך לחתום שוב אחרי שחזר לטופס',
        'מה ההבדל בין שמירה אוטומטית לשמירה והמשך אחר כך',
        'כמה זמן עובד הקישור להמשך המילוי',
      ],
      en: [
        'let respondents save and continue later',
        'email respondents a link to finish the form',
        'continue a form on another device',
        'why is there no save and continue on my form',
        'where do saved drafts show up',
        'auto save versus save and continue later',
      ],
    },
    keywords: {
      he: ['שמירה והמשך', 'המשך אחר כך', 'להמשיך אחר כך', 'קישור להמשך', 'טיוטה', 'טיוטות', 'מכשיר אחר', 'שמירה אוטומטית', 'קישור במייל', 'להמשיך מאיפה שעצרתי'],
      en: ['save and continue', 'save for later', 'resume link', 'continue later', 'draft', 'save progress', 'another device', 'auto save'],
    },
    gates: [
      {
        feature: 'partial_submissions',
        closed: 'This owner plan does not include save and continue later; it comes with the Basic plan and above. On this plan the {label:editor.form_settings.submission.save_for_later} switch stays off with an upgrade tag, and respondents are not offered an emailed link. {label:editor.form_settings.submission.auto_save}, in the same section, is free on every plan, but it brings progress back only in the same browser on the same device.',
      },
    ],
    knowledge:
      'Save and continue later lets a respondent save a form partway through and get an email with a link that reopens it on any device, with what they filled in and on the step where they stopped. '
      + 'It is set per form in the editor: {label:editor.settings_button}, the {label:editor.settings_modal.submission} tab, the {label:editor.form_settings.submission.buttons_section} section, the {label:editor.form_settings.submission.save_for_later} switch. It is on by default on every form whose plan includes it. '
      + 'Respondents see {label:forms.save_for_later.action} as a quiet link under the form\'s buttons from the first step, and only on a long form: every multi-step form, a single-page form with 10 or more questions, or a one-question-per-screen form with 5 or more. A shorter single-page form never shows it. Saving needs at least one answer besides a signature. The editor preview shows the action but sends no email. '
      + 'The respondent types an email address, already filled in when they answered an email question, and is told that the owner can see what they saved before they send it. Formy emails the link in the form\'s language. The link works for 30 days from the last save, each save moves that date forward, and it stops working once the form is sent. Saving again to the same address updates the draft without another email; a new address gets a new link and the old one stops working, and {label:forms.save_for_later.not_my_address} cancels a link sent to a wrong address so another can be typed. After a save the link keeps up with the respondent: a new step, leaving the page or a pause in typing saves the draft again to the same link, without another email, and the line under the action shows when it was last saved. '
      + 'A draft keeps the answers, uploaded files and the step. It never keeps a drawn signature or a stamp placed with it: the respondent is told so before saving and signs again before sending. If the form was changed after the save, the answers come back and the respondent starts from the first page. '
      + 'So that a public form cannot be used to send mail, Formy sends at most 5 links an hour to one address, 60 an hour from one network address and 300 an hour for one form; saving again to the same address is not counted. '
      + 'It is not offered while the privacy preset {label:editor.form_settings.privacy.preset_protected_title} is on, on a form set to {label:editor.form_settings.submission.action_update}, on a signing form with {label:evidence.labels.protected}, or on an edit link, a prefilled personal link or a bulk-send invitation, which already lead to their own response. When the owner turns it off or the plan no longer includes it, the action disappears, and links already sent open a notice that the form no longer keeps drafts. '
      + 'For the owner, a saved draft is a response in progress: it shows in {label:forms.show.nav.submissions}, {label:forms.show.nav.summary} and the export with the status {label:forms.submissions.status.partial}, even when {label:editor.form_settings.submission.collect_partial} is off, and becomes a completed response when it is sent. Like any partial response it sends no notification and reaches no integration until then. A draft kept only for its link is deleted a day after the link stopped working, unless the form collects partial responses. '
      + 'It is not the same as {label:editor.form_settings.submission.auto_save}, in the same section and free on every plan, which keeps progress in the respondent\'s browser and brings it back only in that browser on the same device, with no email and no link. Nor is it {label:editor.form_settings.submission.editable_submissions}, which gives a respondent an edit link to a response after it was sent.',
    location: {
      labelKeys: [
        'editor.settings_button',
        'editor.settings_modal.submission',
        'editor.form_settings.submission.buttons_section',
        'editor.form_settings.submission.save_for_later',
        'editor.form_settings.submission.save_for_later_help',
        'editor.form_settings.submission.auto_save',
        'forms.save_for_later.action',
        'forms.save_for_later.not_my_address',
        'forms.submissions.status.partial',
        'editor.form_settings.submission.collect_partial',
      ],
      files: [
        'client/components/open/forms/components/form-components/FormSubmissionSettings.vue',
        'client/components/open/forms/save-for-later/SaveForLaterAction.vue',
        'client/components/open/forms/save-for-later/ResumeLinkNotice.vue',
        'client/lib/forms/save-for-later.js',
        'api/app/Service/Forms/SaveForLater/ResumeLinks.php',
        'api/app/Http/Controllers/Forms/ResumeLinkController.php',
        'api/app/Models/Forms/FormResumeLink.php',
        'api/config/formy.php',
        'api/config/plans.php',
      ],
    },
    docs: 'features/save-and-continue',
    see: ['partial-submissions', 'editable-submissions', 'responses-view'],
  },
  {
    id: 'partial-submissions',
    area: 'responses',
    summary: {
      en: 'Partial submissions save unfinished responses so owners can see abandonment and partial data when the form is configured for it.',
      he: 'תגובות חלקיות שומרות מילוי שלא הושלם כדי שבעלי הטופס יראו נטישה ונתונים חלקיים כשהטופס מוגדר לכך.',
    },
    asks: {
      he: [
        'איך שומרים תגובות חלקיות',
        'אפשר לראות מי התחיל ולא סיים',
        'איך מפעילים איסוף תגובות חלקיות',
        'איפה מסננים תגובות בתהליך',
        'תגובות חלקיות מופיעות בסיכום?',
        'למה סטטוס חלקי נעול לי',
      ],
      en: [
        'collect partial responses',
        'see people who started but did not finish',
        'turn on partial submissions',
        'filter partial responses',
        'partial responses in summary',
      ],
    },
    keywords: {
      he: ['תגובות חלקיות', 'בתהליך', 'נטישה', 'לא סיים', 'שמירת טיוטה', 'התחיל למלא', 'סטטוס'],
      en: ['partial submissions', 'partial responses', 'in progress', 'abandoned', 'unfinished', 'status filter'],
    },
    gates: [
      {
        feature: 'partial_submissions',
        closed: 'This owner plan does not include partial submissions. The feature comes with the Basic plan and above; on this plan the {label:editor.form_settings.submission.collect_partial} setting and the partial-status controls show an upgrade notice instead of exposing unfinished responses.',
      },
    ],
    // PublicFormController and AnswerFormRequest both require the form setting and plan feature before partial rows are accepted.
    knowledge:
      'Turn on partial-response collection in the editor: {label:editor.settings_button}, the {label:editor.form_settings.submission.title} tab, {label:editor.form_settings.submission.advanced_options}, then {label:editor.form_settings.submission.collect_partial}. '
      + 'When the form also has the plan feature, unfinished responses are saved with the partial status; completed responses keep the completed status. '
      + 'In {label:forms.show.nav.submissions}, the status filter uses {label:forms.submissions.status.all}, {label:forms.submissions.status.completed}, and {label:forms.submissions.status.partial}. The table can include the {label:forms.submissions.columns.status} column, and data exports can include {label:editor.export.status}. '
      + 'In {label:forms.show.nav.summary}, the summary has its own status filter: {label:forms.stats.summary.status_all}, {label:forms.stats.summary.status_completed}, and {label:forms.stats.summary.status_partial}. '
      + 'In {label:forms.show.nav.analytics}, the chart includes a partial-submissions series only when the form setting is on and the plan can use partial submissions. '
      + 'A partial response sends no notification and is not delivered to integrations or Google Sheets; they receive the response once it is submitted in full. '
      + 'Collecting partial responses is for the owner\'s view of unfinished responses: the respondent gets no link from it. To let respondents save and finish later on any device, the separate {label:editor.form_settings.submission.save_for_later} switch (same plan, on by default) emails them a link, and the drafts they save show with the status {label:forms.submissions.status.partial} even when {label:editor.form_settings.submission.collect_partial} is off.',
    location: {
      labelKeys: [
        'editor.settings_button',
        'editor.form_settings.submission.title',
        'editor.form_settings.submission.advanced_options',
        'editor.form_settings.submission.collect_partial',
        'forms.show.nav.submissions',
        'forms.submissions.status.all',
        'forms.submissions.status.completed',
        'forms.submissions.status.partial',
        'forms.submissions.columns.status',
        'editor.export.status',
        'forms.show.nav.summary',
        'forms.stats.summary.status_all',
        'forms.stats.summary.status_completed',
        'forms.stats.summary.status_partial',
        'forms.show.nav.analytics',
      ],
      files: [
        'client/components/open/forms/components/form-components/FormSubmissionSettings.vue',
        'client/components/open/tables/OpenTable.vue',
        'client/components/open/forms/components/FormSummary.vue',
        'client/components/open/forms/components/FormStats.vue',
        'client/composables/components/tables/useTableState.js',
        'api/app/Http/Requests/AnswerFormRequest.php',
        'api/app/Http/Controllers/Forms/PublicFormController.php',
        'api/config/plans.php',
      ],
    },
    see: ['responses-view', 'response-summary', 'form-analytics', 'responses-export', 'save-and-continue'],
  },
  {
    id: 'response-summary',
    area: 'responses',
    summary: {
      en: 'The Summary tab is the free per-question response summary: counts, answer distributions and field-specific aggregates over a date range.',
      he: 'לשונית סיכום היא סיכום תגובות לפי שאלה בחינם: ספירות, התפלגויות ותובנות לפי שדה בטווח תאריכים.',
    },
    asks: {
      he: [
        'איפה רואים סיכום תשובות לפי שאלה',
        'יש גרפים לתשובות בטופס',
        'איך רואים כמה ענו על כל אפשרות',
        'האם סיכום התגובות בתשלום',
        'אפשר לסנן סיכום לפי תאריך',
        'מה ההבדל בין סיכום לאנליטיקה',
      ],
      en: [
        'summary of answers by question',
        'response charts by field',
        'how many chose each option',
        'is response summary free',
        'summary date filter',
      ],
    },
    keywords: {
      he: ['סיכום', 'סיכום תגובות', 'לפי שאלה', 'התפלגות', 'גרפים', 'ספירות', 'ממוצע', 'טווח תאריכים'],
      en: ['summary', 'response summary', 'per question', 'distribution', 'charts', 'counts', 'average', 'date range'],
    },
    // api/config/plans.php keeps response_summary true on every tier; analytics is the paid sibling.
    knowledge:
      'Open the form page tab {label:forms.show.nav.summary}. This is about the answers themselves, not traffic to the form, and the response-summary feature is enabled on every plan. '
      + 'The page title is {label:forms.stats.summary.title}. It shows {label:forms.stats.summary.total_submissions}, date filtering, and one card per supported field. '
      + 'Depending on field type, cards show answer distributions, answered versus skipped counts, numeric {label:forms.stats.summary.average}, {label:forms.stats.summary.minimum} and {label:forms.stats.summary.maximum}, rating averages, date ranges, matrix summaries, payment totals, file summaries, or a text-value list with a load-more action. '
      + 'If the form collects partial responses, the summary can filter by {label:forms.stats.summary.status_all}, {label:forms.stats.summary.status_completed}, or {label:forms.stats.summary.status_partial}. '
      + 'For very large result sets, the summary is calculated from the most recent 10,000 matching submissions and shows a recent-responses notice. Completion rate and average completion time tiles are present but disabled on this summary page; those traffic-style metrics belong to {label:forms.show.nav.analytics}. '
      + 'The date range opens on the last six months; widen it to include older responses. Calculated fields have no summary card, there is no NPS calculation, and the summary itself cannot be exported or shared: export the responses instead.',
    location: {
      labelKeys: [
        'forms.show.nav.summary',
        'forms.stats.summary.title',
        'forms.stats.summary.total_submissions',
        'forms.stats.summary.average',
        'forms.stats.summary.minimum',
        'forms.stats.summary.maximum',
        'forms.stats.summary.load_more',
        'forms.stats.summary.status_all',
        'forms.stats.summary.status_completed',
        'forms.stats.summary.status_partial',
        'forms.stats.summary.recent_notice_title',
        'forms.show.nav.analytics',
      ],
      files: [
        'client/pages/forms/[slug]/show/summary.vue',
        'client/components/open/forms/components/FormSummary.vue',
        'client/components/open/forms/components/summary/SummaryFieldCard.vue',
        'api/app/Http/Controllers/Forms/FormStatsController.php',
        'api/app/Service/Forms/FormSummaryService.php',
        'api/config/plans.php',
      ],
    },
    see: ['form-analytics', 'partial-submissions', 'responses-view'],
  },
  {
    id: 'form-analytics',
    area: 'responses',
    summary: {
      en: 'The Analytics tab is the paid form-traffic view: views, completed responses, completion rate, duration, drop-off over time and traffic breakdown.',
      he: 'לשונית אנליטיקה היא תצוגת תנועה בתשלום: צפיות, תגובות שהושלמו, שיעור השלמה, משך מילוי, נטישה לאורך זמן ופילוח תנועה.',
    },
    asks: {
      he: [
        'כמה אנשים צפו בטופס ולא מילאו',
        'כמה נכנסו לטופס',
        'מאיפה מגיעים האנשים לטופס',
        'איפה רואים אנליטיקה של הטופס',
        'כמה צפיות היו לטופס',
        'איך רואים אחוזי השלמה',
        'אפשר לראות נטישה לאורך זמן',
        'למה האנליטיקה נעולה',
        'מה ההבדל בין אנליטיקה לסיכום',
        'אנליטיקה זמינה במסלול חינמי?',
      ],
      en: [
        'where are form analytics',
        'form views and completion rate',
        'drop off over time',
        'why is analytics locked',
        'analytics versus summary',
      ],
    },
    keywords: {
      he: ['אנליטיקה', 'סטטיסטיקות', 'צפיות', 'אחוזי השלמה', 'משך ממוצע', 'נטישה', 'מקור תנועה', 'דוגמה', 'שדרוג', 'צפו', 'נכנסו', 'כניסות', 'תנועה'],
      en: ['analytics', 'stats', 'views', 'completion rate', 'average duration', 'drop off', 'traffic', 'upgrade', 'sample data'],
    },
    gates: [
      {
        feature: 'analytics',
        closed: 'This owner plan does not include form analytics. Analytics comes with the Basic plan and above; on this plan {label:forms.show.nav.analytics} shows sample data behind an upgrade banner, while {label:forms.show.nav.summary} remains available for free.',
      },
    ],
    // stats.vue still renders the locked page with sample numbers; API stats endpoints enforce PlanPolicy::assertCanViewAnalytics.
    knowledge:
      'Open the form page tab {label:forms.show.nav.analytics}. Analytics is about the form traffic and funnel, while {label:forms.show.nav.summary} is about answers by question. '
      + 'The top cards show hard-coded metric labels in the page: {ui:client/pages/forms/[slug]/show/stats.vue|צפיות}, {ui:client/pages/forms/[slug]/show/stats.vue|תגובות}, {ui:client/pages/forms/[slug]/show/stats.vue|אחוזי השלמה}, and {ui:client/pages/forms/[slug]/show/stats.vue|משך ממוצע}. '
      + 'Below that, {ui:client/components/open/forms/components/FormStats.vue|צפיות והיסטוריית תגובות} charts daily views and completed responses over a selected date range, and includes partial responses only when partial submissions are enabled and available. '
      + 'The page also shows traffic breakdowns from form-view metadata: source, device, country, browser and operating system. '
      + 'When analytics is not included, the same page stays visible with blurred/sample numbers and an upgrade banner that says the real form views, completion, drop-off and traffic breakdown open on the required plan; the free {label:forms.show.nav.summary} tab remains the place for per-question response summaries.',
    location: {
      labelKeys: [
        'forms.show.nav.analytics',
        'forms.show.nav.summary',
        'forms.stats.seo_title',
        'forms.submissions.refresh',
      ],
      files: [
        'client/pages/forms/[slug]/show/stats.vue',
        'client/components/open/forms/components/FormStats.vue',
        'client/components/open/forms/components/FormTrafficBreakdown.vue',
        'api/app/Http/Controllers/Forms/FormStatsController.php',
        'api/app/Service/Plans/PlanPolicy.php',
        'api/config/plans.php',
      ],
    },
    see: ['response-summary', 'partial-submissions'],
  },
  // BatchFillController + ProcessBatchFillRun: one ordinary response per ticked list row, through StoreFormSubmissionJob::forBatchFill.
  {
    id: 'batch-fill',
    area: 'responses',
    summary: {
      en: 'Keep a saved list for a form, tick rows, and Formy creates one ordinary response per row, with its own number, PDF, email copy and connections, without sending anyone a link.',
      he: 'שומרים רשימה קבועה לטופס, מסמנים שורות, ו-Formy יוצרת תגובה רגילה לכל שורה, עם מספר, PDF, עותק במייל וחיבורים משלה, בלי לשלוח קישור לאף אחד.',
    },
    asks: {
      he: [
        'להפיק קבלות לכל הדיירים',
        'איך מפיקים קבלה חודשית לכל דייר בבניין',
        'יש לי רשימה של דירות וסכומים, אפשר ליצור ממנה תגובות',
        'איך ממלאים את הטופס בשביל הרבה אנשים בבת אחת',
        'אפשר לייבא תגובות מאקסל',
        'איך רואים מי עוד לא שילם החודש',
        'קבלות על דמי ועד בית לכל הבניין',
        'תעודת השתתפות לכל המשתתפים בקורס',
        'אישור חברות לכל החברים במועדון',
      ],
      en: [
        'create a receipt for every tenant',
        'fill the form for many people at once',
        'import responses from Excel',
        'monthly dues receipts from a list',
        'who has not paid this month',
        'a certificate for every participant',
      ],
    },
    keywords: {
      he: ['מילוי מרוכז', 'רשימה', 'רשימת דיירים', 'קבלות', 'דיירים', 'ועד בית', 'דמי ועד', 'ייבוא תגובות', 'מאקסל', 'הדבקה מאקסל', 'מי לא שילם', 'תשלום חודשי', 'תעודות', 'הרבה תגובות'],
      en: ['batch fill', 'bulk create responses', 'import responses', 'roster', 'list', 'receipts', 'monthly dues', 'paste from excel', 'who has not paid', 'many responses'],
    },
    knowledge:
      'On a saved form, the {label:forms.show.nav.batch_fill} tab sits next to {label:forms.show.nav.submissions}. It keeps one saved list per form ({label:batch_fill.header.list}): a row per person or unit, such as an apartment, a child or a member, and columns that are the form fields that differ per row, such as the payer, the apartment number, an email field and the amount. '
      + 'Rows come from {label:batch_fill.import.paste} from Excel or Google Sheets (header names are matched to fields, and amounts like 1,450 or with a shekel sign are read as numbers), a {label:batch_fill.import.csv}, {label:batch_fill.import.contacts}, or typing. The list is the stable roster; a change made only for one round stays in that round. '
      + 'Each round the owner ticks rows, fills {label:batch_fill.shared.title} for the other fields (dates start at today, and nothing period-specific such as last month\'s period is carried over silently), and presses {label:batch_fill.bar.check_and_create}. Formy checks every ticked row by the form\'s own rules and shows, before anything happens, how many responses will be created, the running numbers they are expected to get in list order, every email, copy to the respondent and SMS that will go out (each can be switched off for the round), and the connections that will run, with Morning shown first because its tax documents cannot be undone. '
      + 'After confirmation it creates one ordinary response per row, in list order, through the same path as a submitted form: its own running number, PDF, notifications and connections. Nobody on the list is sent a link. Progress shows on each row; the summary offers {label:batch_fill.strip.download_zip} and {label:batch_fill.strip.open_responses}. Responses created this way say so in the responses table and the response panel. '
      + 'Each row shows its last response from the list, and {label:batch_fill.toolbar.no_response_since} shows the rows with no response since a date, by default the first of this month, which is how a house committee sees who has not paid yet. '
      + 'It cannot be used on a form that collects a signature, runs a signing round, takes a payment or requires a file upload. The owner must never sign on someone else\'s behalf: to collect signatures, send the form to each person with {label:bulk_send.title}. Read-only members do not see the tab. A list holds up to 1,000 rows, and one round creates up to 500 responses. '
      + 'The assistant can turn a pasted or dictated list into rows for the list; they appear on a card, and nothing is saved until the owner presses {label:editor.ai_chat.batch_fill.add} or {label:editor.ai_chat.batch_fill.replace}. The assistant never creates responses and never sends anything.',
    gates: [
      {
        // Batch fill is sold with bulk send, on its plan feature.
        feature: planFeatureFor('batch_fill'),
        closed:
          '{label:forms.show.nav.batch_fill} comes with {label:plan_limits.plan_labels.lite} and above and is withheld during a trial. On this workspace the tab explains what it does and offers an upgrade; until then, each response can be added by filling the form.',
      },
    ],
    location: {
      labelKeys: [
        'forms.show.nav.batch_fill',
        'forms.show.nav.submissions',
        'batch_fill.header.list',
        'batch_fill.import.paste',
        'batch_fill.import.csv',
        'batch_fill.import.contacts',
        'batch_fill.shared.title',
        'batch_fill.bar.check_and_create',
        'batch_fill.strip.download_zip',
        'batch_fill.strip.open_responses',
        'batch_fill.toolbar.no_response_since',
        'bulk_send.title',
        'editor.ai_chat.batch_fill.add',
        'editor.ai_chat.batch_fill.replace',
        'plan_limits.plan_labels.lite',
      ],
      files: [
        'client/pages/forms/[slug]/show/batch-fill.vue',
        'client/components/batch-fill/BatchFillConfirm.vue',
        'client/components/open/forms/components/form-components/AiChatBatchFillCard.vue',
        'api/app/Http/Controllers/Forms/BatchFillController.php',
        'api/app/Services/BatchFill/BatchFillEligibility.php',
        'api/app/Jobs/BatchFill/ProcessBatchFillRun.php',
      ],
    },
    docs: 'features/batch-fill',
    see: ['responses-view', 'response-pdf', 'contacts', 'send-for-signature'],
  },
]

export default responsesCapabilities
