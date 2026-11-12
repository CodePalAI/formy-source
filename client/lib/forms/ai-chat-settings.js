/**
 * The form-level settings the AI assistant is allowed to change.
 *
 * This list is the client half of `FormSettingsCatalog` on the API, and it
 * exists in three places at once for three different reasons: the turn request
 * sends these keys so the model can tell a real change from a request for what
 * the form already has, `applyTurn` merges the patch that comes back, and the
 * undo snapshot has to cover exactly the same ground or a single click would
 * put the questions back and leave the form purple.
 *
 * Duplication across a language boundary drifts, so `FormSettingsCatalogTest`
 * reads this file and fails when the two stop agreeing. Adding a setting means
 * one entry in the catalog and one here.
 */

/** Settings that live directly on the form. */
export const AI_CHAT_SETTING_KEYS = [
  'color',
  'theme',
  'border_radius',
  'size',
  'text_size',
  'font_family',
  'width',
  'dark_mode',
  'transparent_background',
  'uppercase_labels',
  'no_branding',
  'show_progress_bar',
  'auto_focus',
  'auto_save',
  'confetti_on_submission',
  'use_captcha',
  'require_signer_identity_verification',
  'submit_button_text',
  're_fillable',
  're_fill_button_text',
  'max_submissions_count',
  'success_template',
  'submitted_text',
  'success_cta_text',
  'success_cta_url',
  'redirect_url',
  'can_be_indexed',
  'enable_partial_submissions',
  'save_for_later',
  'enable_ip_tracking',
  'editable_submissions',
]

/**
 * Settings that live inside an object on the form.
 *
 * These merge rather than replace. The server sends only the keys the turn
 * changed, and `pdf_settings` in particular holds keys the assistant is not
 * offered at all — overwriting the object would silently reset them.
 */
export const AI_CHAT_SETTING_CONTAINERS = ['seo_meta', 'pdf_settings']

export const AI_CHAT_SETTING_PATHS = [...AI_CHAT_SETTING_KEYS, ...AI_CHAT_SETTING_CONTAINERS]

/**
 * What the form currently holds for every setting the assistant can change.
 *
 * Absent keys are sent as `null` rather than omitted: "this form has no accent
 * colour set" and "we did not tell you about the accent colour" are different
 * facts, and only the first one lets the model decline a request for a change
 * that is already in place.
 */
export function captureChatSettings(form) {
  if (!form || typeof form !== 'object') return {}

  const settings = {}
  for (const key of AI_CHAT_SETTING_KEYS) {
    settings[key] = form[key] ?? null
  }
  for (const key of AI_CHAT_SETTING_CONTAINERS) {
    settings[key] = form[key] && typeof form[key] === 'object' && !Array.isArray(form[key])
      ? { ...form[key] }
      : null
  }

  return JSON.parse(JSON.stringify(settings))
}

/** The subset of `patch` this client recognises, with the containers merged. */
export function mergeChatSettings(current, patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return null

  const merged = {}
  for (const key of AI_CHAT_SETTING_KEYS) {
    if (Object.hasOwn(patch, key)) merged[key] = patch[key]
  }

  for (const key of AI_CHAT_SETTING_CONTAINERS) {
    const incoming = patch[key]
    if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) continue

    const existing = current?.[key] && typeof current[key] === 'object' && !Array.isArray(current[key])
      ? current[key]
      : {}
    merged[key] = { ...existing, ...incoming }
  }

  return Object.keys(merged).length ? merged : null
}

/**
 * Write a patch onto the form in place.
 *
 * @returns {boolean} whether anything was written, so the caller can tell a
 *          settings-only turn that did work from one that did not.
 */
export function applyChatSettings(form, patch) {
  const merged = mergeChatSettings(form, patch)
  if (!form || !merged) return false

  Object.assign(form, merged)

  return true
}
