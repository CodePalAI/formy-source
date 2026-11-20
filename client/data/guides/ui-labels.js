/**
 * @fileoverview The interface labels the workflow guides quote
 * (data/guides/bodies/*.js, written as [[key]] in the help center's markup,
 * lib/help/rich-text.js), spelled exactly as the product shows them.
 *
 * Three kinds of key, as in data/help/ui-labels.js:
 *   - an i18n key of client/i18n/lang/he.json (GUIDE_UI_LABELS);
 *   - `block.<type>`: the name of a block in the editor's block list, as
 *     client/data/blocks_types.json titles it (GUIDE_BLOCK_LABELS);
 *   - `ui:<name>`: a label a component or data file writes out itself rather
 *     than through he.json (GUIDE_COMPONENT_LABELS, with the file).
 *
 * test/unit/workflow-guides.test.ts compares every i18n value with he.json and
 * every block name with blocks_types.json, checks that every component label is
 * still in its file, and fails on a listed label no guide quotes, so a label
 * renamed in the product fails the test before a guide quotes a button that no
 * longer exists.
 */

export const GUIDE_UI_LABELS = Object.freeze({
  'bulk_send.import.download_template': 'הורדת קובץ לדוגמה',
  'bulk_send.mode.fill': 'שליחה למילוי',
  'bulk_send.mode.sign': 'שליחה לחתימה',
  'bulk_send.remind': 'תזכורת',
  'bulk_send.step_recipients.tab_import': 'הדבקה או קובץ',
  'bulk_send.title': 'שליחה מרוכזת',
  'document_template.add_document': 'צירוף PDF מקורי',
  'document_template.settings_title': 'טופס על גבי PDF מקורי',
  'editor.export.button': 'ייצוא',
  'editor.export.formats.attachments_zip': 'קבצים שהועלו · קובץ ZIP',
  'editor.export.formats.xlsx': 'גיליון Excel · XLSX',
  'editor.field_options.allow_camera_uploads': 'העלאה מהמצלמה',
  'editor.field_options.allow_multiple_files': 'העלאת כמה קבצים',
  'editor.field_options.allowed_file_types': 'סוגי קבצים מותרים',
  'editor.field_options.decoder_code128': 'קוד 128',
  'editor.field_options.decoder_code39': 'קוד 39',
  'editor.field_options.decoder_ean13': 'EAN-13 (מספר פריט אירופי)',
  'editor.field_options.decoder_ean8': 'EAN-8 (מספר פריט אירופי)',
  'editor.field_options.decoder_qr': 'קוד QR',
  'editor.field_options.decoder_upce': 'UPC-E (קוד פריט אוניברסלי)',
  'editor.field_options.decoders': 'מפענחים',
  'editor.field_options.generates_auto_increment_id': 'מספר רץ אוטומטי',
  'editor.field_options.max_file_size': 'גודל קובץ מרבי (ב-MB)',
  'editor.field_options.multi_lines': 'קלט מרובה שורות',
  'editor.field_options.prefill': 'ערך ממולא מראש',
  'editor.field_options.remember_on_device': 'לאפשר למשיב לזכור את הערך במכשיר שלו',
  'editor.field_panel.add_field': 'הוספת שדה',
  'editor.field_panel.advanced_logic': 'לוגיקה מתקדמת',
  'editor.field_panel.input_fields': 'שדות קלט',
  'editor.field_panel.submission_copy.enable': 'הפעלת שליחת עותק',
  'editor.field_panel.submission_copy.title': 'שליחת עותק מהטופס',
  'editor.field_state.disabled': 'מושבת',
  'editor.field_state.hidden': 'מוסתר',
  'editor.field_state.label': 'מצב השדה',
  'editor.field_state.required': 'חובה',
  'editor.form_settings.pdf.enable': 'יצירת PDF לכל תגובה',
  'editor.form_settings.pdf.include_signature_certificate': 'צירוף תעודת השלמת חתימה אלקטרונית',
  'editor.form_settings.pdf.show_on_thank_you': 'כפתור הורדה בעמוד התודה',
  'editor.form_settings.pdf.title': 'קובץ PDF של תגובות',
  'editor.form_settings.submission.auto_save': 'שמירה אוטומטית של תגובת הטופס',
  'editor.form_settings.submission.redirect': 'הפניה',
  'editor.form_settings.submission.redirect_url': 'כתובת הפניה',
  'editor.form_settings.submission.retention_title': 'שמירת תגובות',
  'editor.logic.actions_title': 'מה לעשות בשדה הזה',
  'editor.logic.when_true': 'כשהתנאים הבאים מתקיימים',
  'editor.logic_overview.button': 'בדיקת לוגיקה',
  'editor.logic_overview.trial_title': 'מילוי לדוגמה',
  'editor.settings_button': 'הגדרות',
  'editor.settings_modal.submission': 'שליחה ותגובות',
  'editor.signing.action_approve': 'אישור',
  'editor.signing.action_sign': 'חתימה',
  'editor.signing.add_step': 'הוספת שלב',
  'editor.signing.enable': 'הפעלת סבב חתימות',
  'editor.signing.expiry_hours': 'פקיעת תוקף אחרי (שעות)',
  'editor.signing.mode_fixed': 'כתובת קבועה',
  'editor.signing.mode_from_field': 'לפי תשובה בטופס',
  'editor.signing.recipient_field': 'שדה המייל',
  'editor.signing.recipient_source': 'מי הנמען',
  'editor.signing.require_otp': 'דרישת אימות בקוד חד־פעמי',
  'editor.signing.round_end_title': 'בסיום הסבב',
  'editor.signing.save': 'שמירת הסבב',
  'editor.signing.step_action': 'מה נדרש מהם',
  'editor.signing.title': 'סבב חתימות',
  'form_logic.actions.require_answer': 'הפיכת השדה לחובה',
  'form_logic.actions.show_block': 'הצגת שדה',
  'form_logic.comparators.equals': 'שווה ל',
  'forms.integrations.add_button': 'הוספת אינטגרציה',
  'forms.share.home_screen.title': 'גישה מהירה מהטלפון',
  'forms.share.url_prefill.cta': 'מילוי מראש ב-URL',
  'forms.share.url_prefill.generate': 'יצירת URL עם מילוי מראש',
  'forms.show.nav.integrations': 'אינטגרציות',
  'forms.show.nav.share': 'שיתוף',
  'forms.show.nav.submissions': 'תגובות',
  'integrations.google_drive.folder_path': 'תיקיות משנה לפי שדות הטופס',
  'integrations.google_drive.root_folder': 'תיקיית השורש',
  'integrations.logic.title': 'מתי האינטגרציה תרוץ?',
  'integrations.sms.mode_fixed': 'מספרים קבועים של בעל הטופס או הצוות',
  'signing.cta_approve': 'אישור',
  'signing.cta_changes': 'החזרה לתיקון',
  'signing.cta_decline': 'דחייה',
  'signing.cta_sign': 'חתימה ואישור',
  'signing.status.completed': 'הושלם',
  'signing.timeline.download_all': 'הורדת כל הגרסאות',
  'signing.timeline.reassign': 'החלפת נמען',
  'signing.timeline.remind': 'שליחת תזכורת',
  'signing.timeline.title': 'סבב החתימות',
})

export const GUIDE_BLOCK_LABELS = Object.freeze({
  barcode: 'קורא ברקוד',
  computed: 'שדה מחושב',
  email: 'אימייל',
  files: 'קובץ',
  number: 'מספר',
  repeater: 'רשימת פריטים',
  select: 'בחירה',
  signature: 'חתימה',
  text: 'הזנת טקסט',
})

export const GUIDE_COMPONENT_LABELS = Object.freeze({
  'ui:integrations.accounting': Object.freeze({ text: 'הנהלת חשבונות', file: 'client/data/forms/integrations.json' }),
  'ui:integrations.morning': Object.freeze({ text: 'מורנינג (חשבונית ירוקה)', file: 'client/data/forms/integrations.json' }),
  'ui:integrations.sms': Object.freeze({ text: 'התראת SMS', file: 'client/data/forms/integrations.json' }),
  'ui:morning.activation_warning': Object.freeze({ text: 'הפעלה מפיקה מסמכים אמיתיים', file: 'client/components/open/integrations/MorningIntegration.vue' }),
  'ui:morning.connection': Object.freeze({ text: 'חיבור למורנינג', file: 'client/components/open/integrations/MorningIntegration.vue' }),
  'ui:morning.document_type': Object.freeze({ text: 'סוג מסמך', file: 'client/components/open/integrations/MorningIntegration.vue' }),
  'ui:morning.preview': Object.freeze({ text: 'תצוגה מקדימה', file: 'client/components/open/integrations/MorningIntegration.vue' }),
  'ui:morning.send_email': Object.freeze({ text: 'מורנינג תשלח את המסמך ללקוח באימייל', file: 'client/components/open/integrations/MorningIntegration.vue' }),
  'ui:morning.type_deal': Object.freeze({ text: 'חשבון עסקה / פרופורמה (300)', file: 'client/components/open/integrations/MorningIntegration.vue' }),
  'ui:morning.type_tax_invoice': Object.freeze({ text: 'חשבונית מס (305)', file: 'client/components/open/integrations/MorningIntegration.vue' }),
})

/** The label a [[key]] stands for, or null when the key is unknown. */
export function guideLabel(key) {
  if (typeof key !== 'string') return null
  if (key.startsWith('block.')) {
    const type = key.slice('block.'.length)
    return Object.prototype.hasOwnProperty.call(GUIDE_BLOCK_LABELS, type) ? GUIDE_BLOCK_LABELS[type] : null
  }
  if (key.startsWith('ui:')) return GUIDE_COMPONENT_LABELS[key]?.text ?? null
  return Object.prototype.hasOwnProperty.call(GUIDE_UI_LABELS, key) ? GUIDE_UI_LABELS[key] : null
}
