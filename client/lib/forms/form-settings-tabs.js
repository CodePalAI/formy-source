/**
 * Ownership and validation rules for the form-editor settings modal.
 *
 * The settings tabs all write straight into `working_form.content`, so until
 * now a tab had no identity of its own: nothing knew which fields belonged to
 * which tab, nothing validated them, and the only feedback on a bad value was a
 * 422 from the autosave two seconds after the user had already moved on.
 *
 * This module gives each tab two things:
 *
 *   1. `SETTINGS_TAB_FIELDS` — the root form keys the tab owns. That is what
 *      makes "save what I changed here" and "undo what I changed here"
 *      expressible at all, because it bounds the diff to the tab.
 *   2. `validateSettingsTab()` — the rules that must hold before the user is
 *      allowed to leave the tab.
 *
 * Like `form-save-errors.js` this stays i18n-free: issues carry a `messageKey`
 * and `messageParams`, and the calling component resolves them through
 * `useI18n()`. Pure in, pure out, so it is unit-testable without a component.
 *
 * The rules are deliberately conservative. A guard that blocks navigation is
 * only tolerable if it is never wrong, so this validates structural mistakes
 * the server would reject or that silently break the published form — not
 * stylistic ones. SEO title length, for example, already has a character meter
 * and must never block.
 */

import { getFormSavePreflightIssues } from './form-save-errors.js'

/**
 * Root keys each tab owns, used for dirty-tracking, saving, and reverting.
 *
 * `closed_text` genuinely appears in two tabs (General renders it when the form
 * is closed, Security renders it beside the closing date), so it is listed
 * twice on purpose: whichever tab the user edited it in has to be able to
 * revert it.
 */
export const SETTINGS_TAB_FIELDS = Object.freeze({
  'general': Object.freeze([
    'title',
    'tags',
    'visibility',
    'closed_text',
  ]),
  'submission': Object.freeze([
    'submit_button_text',
    'translations',
    'auto_save',
    'save_for_later',
    'database_fields_update',
    'clear_empty_fields_on_update',
    'enable_partial_submissions',
    'enable_ip_tracking',
    'require_signer_identity_verification',
    'signing_document_type',
    'submission_retention_value',
    'submission_retention_unit',
    'redirect_url',
    'success_template',
    'submitted_text',
    'success_cta_text',
    'success_cta_url',
    're_fillable',
    're_fill_button_text',
    'editable_submissions',
    'editable_submissions_button_text',
    'pdf_settings',
    'signature_flow',
  ]),
  'security': Object.freeze([
    'password',
    'closes_at',
    'closed_text',
    'max_submissions_count',
    'max_submissions_reached_text',
    'use_captcha',
    'captcha_provider',
  ]),
  'seo': Object.freeze([
    'seo_meta',
    'custom_domain',
    'slug',
    'can_be_indexed',
  ]),
  'analytics': Object.freeze([
    'analytics',
  ]),
  'custom-code': Object.freeze([
    'custom_code',
    'custom_css',
  ]),
})

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const MENTION_PATTERN = /\{\{|\{[a-z0-9_-]+\}/i

export function settingsTabFields(tabId) {
  return SETTINGS_TAB_FIELDS[tabId] || []
}

function clone(value) {
  if (value === null || typeof value !== 'object') return value
  return JSON.parse(JSON.stringify(value))
}

/**
 * Snapshot just the keys a tab owns.
 *
 * Absent keys are recorded as absent rather than as `undefined` so that
 * reverting can remove a key the user's edit introduced, instead of leaving an
 * explicit `undefined` behind for the serialiser to argue about.
 */
export function readTabValues(tabId, formData) {
  const snapshot = {}
  if (!formData) return snapshot

  for (const field of settingsTabFields(tabId)) {
    snapshot[field] = Object.prototype.hasOwnProperty.call(formData, field)
      ? { present: true, value: clone(formData[field]) }
      : { present: false, value: undefined }
  }

  return snapshot
}

export function tabValuesEqual(a, b) {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
}

export function isTabDirty(tabId, baseline, formData) {
  if (!baseline) return false
  return !tabValuesEqual(baseline, readTabValues(tabId, formData))
}

/**
 * The form as the tab looked on entry, for validating the baseline.
 *
 * Only the tab's own fields are projected back; everything else is copied by
 * reference, which is safe because validators only read.
 */
export function projectTabValues(tabId, formData, snapshot) {
  const projected = { ...(formData || {}) }
  if (!snapshot) return projected

  for (const field of settingsTabFields(tabId)) {
    const entry = snapshot[field]
    if (!entry) continue
    if (entry.present) projected[field] = entry.value
    else delete projected[field]
  }

  return projected
}

/**
 * Write a snapshot from `readTabValues()` back onto the live form.
 *
 * Returns the keys it actually changed so the caller can clear exactly those
 * errors rather than blanket-clearing the form's error bag, which would also
 * discard unrelated server-side errors from a previous failed save.
 */
export function applyTabValues(tabId, form, snapshot) {
  const restored = []
  if (!form || !snapshot) return restored

  for (const field of settingsTabFields(tabId)) {
    const entry = snapshot[field]
    if (!entry) continue

    const current = Object.prototype.hasOwnProperty.call(form, field) ? form[field] : undefined
    if (!entry.present) {
      if (current !== undefined) {
        delete form[field]
        restored.push(field)
      }
      continue
    }

    if (!tabValuesEqual(current, entry.value)) {
      form[field] = clone(entry.value)
      restored.push(field)
    }
  }

  return restored
}

function isBlank(value) {
  return value === null || value === undefined || String(value).trim() === ''
}

function issue(key, messageKey, messageParams = {}) {
  return { key, messageKey, messageParams }
}

/**
 * A positive whole number, or nothing at all.
 *
 * Number inputs hand back strings, and an emptied one hands back `''`, which
 * `Number('')` helpfully turns into 0 — so the blank check has to come first.
 */
function positiveIntegerIssue(value, key, messageKey) {
  if (isBlank(value)) return null
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < 1) {
    return issue(key, messageKey)
  }
  return null
}

/**
 * URL check for fields the user can also template with mention tokens.
 *
 * `redirect_url` accepts `{{field}}` placeholders, so anything containing a
 * mention is left alone — its final shape is only knowable at submit time.
 */
function urlIssue(value, key, messageKey) {
  if (isBlank(value)) return null
  const raw = String(value).trim()
  if (MENTION_PATTERN.test(raw)) return null
  if (raw.startsWith('/')) return null

  try {
    const parsed = new URL(raw)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return issue(key, messageKey)
    }
    return null
  } catch {
    return issue(key, messageKey)
  }
}

const TAB_VALIDATORS = {
  'general': (form) => {
    const issues = []
    if (isBlank(form.title)) {
      issues.push(issue('title', 'editor.settings_guard.errors.title_required'))
    } else if (String(form.title).length > 255) {
      issues.push(issue('title', 'editor.settings_guard.errors.title_too_long', { max: 255 }))
    }
    return issues
  },

  'submission': (form) => {
    const issues = []

    if (isBlank(form.submit_button_text)) {
      issues.push(issue('submit_button_text', 'editor.settings_guard.errors.submit_button_text_required'))
    }

    const retention = positiveIntegerIssue(
      form.submission_retention_value,
      'submission_retention_value',
      'editor.settings_guard.errors.retention_value_invalid',
    )
    if (retention) issues.push(retention)

    const redirect = urlIssue(form.redirect_url, 'redirect_url', 'editor.settings_guard.errors.redirect_url_invalid')
    if (redirect) issues.push(redirect)

    // The CTA button is only reachable if it has somewhere to go, so a label
    // without a URL ships a dead button on the thank-you page.
    if (!isBlank(form.success_cta_text)) {
      if (isBlank(form.success_cta_url)) {
        issues.push(issue('success_cta_url', 'editor.settings_guard.errors.success_cta_url_required'))
      } else {
        const cta = urlIssue(form.success_cta_url, 'success_cta_url', 'editor.settings_guard.errors.success_cta_url_invalid')
        if (cta) issues.push(cta)
      }
    }

    if (form.re_fillable && isBlank(form.re_fill_button_text)) {
      issues.push(issue('re_fill_button_text', 'editor.settings_guard.errors.re_fill_button_text_required'))
    }

    if (form.editable_submissions && isBlank(form.editable_submissions_button_text)) {
      issues.push(issue(
        'editable_submissions_button_text',
        'editor.settings_guard.errors.editable_submissions_button_text_required',
      ))
    }

    return issues
  },

  'security': (form) => {
    const issues = []

    const maxSubmissions = positiveIntegerIssue(
      form.max_submissions_count,
      'max_submissions_count',
      'editor.settings_guard.errors.max_submissions_invalid',
    )
    if (maxSubmissions) issues.push(maxSubmissions)

    if (!isBlank(form.closes_at) && Number.isNaN(new Date(form.closes_at).getTime())) {
      issues.push(issue('closes_at', 'editor.settings_guard.errors.closes_at_invalid'))
    }

    if (form.use_captcha && isBlank(form.captcha_provider)) {
      issues.push(issue('captcha_provider', 'editor.settings_guard.errors.captcha_provider_required'))
    }

    return issues
  },

  'seo': (form) => {
    const issues = []
    // Only validated when the user actually put something there; an empty slug
    // means "keep the generated one".
    if (!isBlank(form.slug)) {
      const slug = String(form.slug).trim()
      if (!SLUG_PATTERN.test(slug)) {
        issues.push(issue('slug', 'editor.settings_guard.errors.slug_invalid'))
      } else if (slug.length < 3) {
        issues.push(issue('slug', 'editor.settings_guard.errors.slug_too_short', { min: 3 }))
      }
    }
    return issues
  },

  'analytics': (form, options) => getFormSavePreflightIssues(form, { ...options, strict: true }),

  // Custom code is arbitrary HTML/CSS by definition; there is nothing here we
  // could reject without being wrong about someone's valid snippet.
  'custom-code': () => [],
}

/**
 * Problems that must be resolved before the user may leave `tabId`.
 *
 * Returns `[{ key, messageKey, messageParams }]`, where `key` matches the
 * `name` prop of the input that owns it so the caller can push it straight into
 * the form's error bag and have the field render it inline.
 */
export function validateSettingsTab(tabId, formData, options = {}) {
  if (!formData) return []
  const validator = TAB_VALIDATORS[tabId]
  if (!validator) return []
  return validator(formData, options) || []
}
