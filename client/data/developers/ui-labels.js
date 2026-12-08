/**
 * @fileoverview The Formy interface labels the developer docs quote, in
 * Hebrew exactly as the product shows them. The docs are written in English
 * and the product's interface is Hebrew only, so a step reads "open
 * <label>" with the label as the reader will see it on screen.
 *
 * A key is either an i18n path in client/i18n/lang/he.json, or `ui:<name>`
 * for a label a component spells out itself, with the file that renders it.
 * test/unit/developer-docs.test.ts checks every label against its source, so
 * a renamed button fails the test instead of leaving the docs pointing at a
 * label that no longer exists.
 *
 * In the page text a label is written [[key]] (lib/help/rich-text.js).
 */

export const DEVELOPER_UI_LABELS = Object.freeze({
  // Account settings: the API tokens tab and its dialog.
  'ui:settings_api_tab': { label: 'גישה ל-API', source: 'client/components/users/settings/Modal.vue' },
  'ui:new_token_button': { label: 'יצירת API Access Token חדש', source: 'client/components/users/settings/AccessTokens.vue' },
  'ui:token_name': { label: 'שם', source: 'client/components/users/settings/AccessTokenModal.vue' },
  'ui:token_abilities': { label: 'הרשאות', source: 'client/components/users/settings/AccessTokenModal.vue' },
  'ui:token_create': { label: 'יצירת API Access Token', source: 'client/components/users/settings/AccessTokenModal.vue' },
  'ui:token_copy': { label: 'העתקת ה-Token', source: 'client/components/users/settings/AccessTokenModal.vue' },
  // The abilities, as the dialog names them (client/composables/query/useTokens.js).
  'ui:ability_manage_integrations': { label: 'ניהול אינטגרציות', source: 'client/composables/query/useTokens.js' },
  'ui:ability_forms_read': { label: 'טפסים - קריאה', source: 'client/composables/query/useTokens.js' },
  'ui:ability_forms_write': { label: 'טפסים - כתיבה', source: 'client/composables/query/useTokens.js' },
  'ui:ability_workspaces_read': { label: 'סביבת עבודה - קריאה', source: 'client/composables/query/useTokens.js' },
  'ui:ability_workspaces_write': { label: 'סביבת עבודה - כתיבה', source: 'client/composables/query/useTokens.js' },

  // A form's screens.
  'forms.show.nav.integrations': { label: 'אינטגרציות' },
  'forms.show.nav.share': { label: 'שיתוף' },
  'forms.integrations.add_button': { label: 'הוספת אינטגרציה' },
  'integrations.card.events': { label: 'אירועים קודמים' },
  'integrations.logic.title': { label: 'מתי האינטגרציה תרוץ?' },

  // The webhook card (client/components/open/integrations/WebhookIntegration.vue).
  'ui:webhook_card': { label: 'התראת Webhook', source: 'client/data/forms/integrations.json' },
  'ui:webhook_url': { label: 'כתובת ה-Webhook', source: 'client/components/open/integrations/WebhookIntegration.vue' },
  'ui:webhook_advanced': { label: 'הגדרות מתקדמות', source: 'client/components/open/integrations/WebhookIntegration.vue' },
  'ui:webhook_secret': { label: 'סוד ה-Webhook', source: 'client/components/open/integrations/WebhookIntegration.vue' },
  'ui:webhook_headers': { label: 'כותרות מותאמות', source: 'client/components/open/integrations/WebhookIntegration.vue' },

  // The PDF setting that adds the response's PDF to automation payloads.
  'editor.form_settings.pdf.webhooks': { label: 'צירוף לאוטומציות' },
  'editor.form_settings.pdf.webhooks_url': { label: 'להוסיף קישור הורדה בלבד' },
  'editor.form_settings.pdf.webhooks_url_base64': { label: 'להוסיף קישור ואת הקובץ עצמו (Base64)' },

  // Workspace settings: how long file links stay valid.
  'workspaces.settings.external_file_links.tab_label': { label: 'אבטחה ונתונים' },
  'workspaces.settings.external_file_links.title': { label: 'תוקף קישורים לקבצים' },

  // The integrations tab's developer reference, and the field settings.
  'forms.automation.title': { label: 'אוטומציה ו-API' },
  'forms.automation.column_id': { label: 'מזהה השדה' },
  'forms.automation.prefill_title': { label: 'קישור עם ערכים ממולאים' },
  'forms.automation.api_title': { label: 'שליחת מסמך ממולא לחתימה' },
  'forms.automation.token_link': { label: 'יצירת טוקן API' },
  'editor.field_panel.field_identifier_integrations': { label: 'מזהה שדה ואינטגרציות' },
  'editor.field_panel.copy_field_id': { label: 'העתקת מזהה שדה' },

  // Prefill and field states.
  'forms.share.url_prefill.cta': { label: 'מילוי מראש ב-URL' },
  'editor.field_state.disabled': { label: 'מושבת' },
  'editor.field_state.hidden': { label: 'מוסתר' },

  // Signing rounds: who a step is sent to.
  'editor.signing.title': { label: 'סבב חתימות' },
  'editor.signing.enable': { label: 'הפעלת סבב חתימות' },
  'editor.signing.add_step': { label: 'הוספת שלב' },
  'editor.signing.recipient_field': { label: 'שדה המייל' },
  'editor.signing.recipient_source': { label: 'מי הנמען' },
  'editor.signing.mode_from_field': { label: 'לפי תשובה בטופס' },
  'editor.signing.mode_fixed': { label: 'כתובת קבועה' },

  // Embedding.
  'editor.presentation.focused_label': { label: 'ממוקד' },
  'ui:embed_section': { label: 'הטמעת הטופס', source: 'client/pages/forms/[slug]/show/share.vue' },

  // AI connections.
  'mcp.settings_label': { label: 'חיבורי AI ‏(MCP)' },
  'mcp.manage_connections': { label: 'ניהול חיבורים' },
  // The consent screen's name for each MCP scope (mcp.grants.*).
  'mcp.grants.context_read': { label: 'קריאת הקשר החיבור והיכולות שלו' },
  'mcp.grants.workspaces_read': { label: 'קריאת מידע על סביבות עבודה' },
  'mcp.grants.forms_metadata_read': { label: 'קריאת מבנה ופרטי טפסים, ללא תגובות' },
  'mcp.grants.submissions_read': { label: 'קריאת הגשות של משיבים' },
  'mcp.grants.data_sensitive_read': { label: 'קריאת מידע רגיש בגבולות שנבחרו' },
  'mcp.grants.submissions_aggregate': { label: 'קריאת נתוני הגשות מצטברים' },
  'mcp.grants.integrations_read': { label: 'קריאת מידע על אינטגרציות' },
  'mcp.grants.data_export': { label: 'ייצוא נתונים' },
  'mcp.grants.artifacts_read': { label: 'קריאת תוצרים שנוצרו' },
  'mcp.grants.account_read': { label: 'קריאת פרטי החשבון' },
  'mcp.grants.operations_read': { label: 'קריאת סטטוס פעולות מואצלות' },
  'mcp.grants.operations_cancel': { label: 'ביטול פעולות מואצלות' },
  'mcp.grants.forms_drafts_write': { label: 'יצירה ועריכה של טיוטות טפסים' },
  'mcp.grants.forms_publish': { label: 'פרסום טפסים' },
  'mcp.grants.forms_history_read': { label: 'קריאת היסטוריית גרסאות של טפסים' },
  'mcp.grants.forms_delete': { label: 'מחיקת טפסים' },
})

/** The Hebrew label for a key, or null. */
export function developerLabel(key) {
  return DEVELOPER_UI_LABELS[key]?.label ?? null
}
