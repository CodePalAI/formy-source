/**
 * Integration keys whose handler actually reads `include_submission_data`.
 *
 * The protected preset masks that flag for every handler, but only these read
 * it, so only these stop carrying the response. Everything else is a data pipe:
 * masking its settings would leave a broken pipe, not a private one, which is
 * why the privacy tab names the rest out loud instead of implying they stopped.
 *
 * `test/unit/privacy-preset-integration-parity.test.ts` joins this list to the
 * PHP handlers through `data/forms/integrations.json`, so a handler that gains
 * or drops the flag fails rather than silently making the warning lie.
 */
export const NOTIFICATION_INTEGRATIONS = Object.freeze([
  'email',
  'slack',
  'discord',
  'telegram',
])

/**
 * Form attributes the server masks on read while the preset is on. Mirrors
 * `FormPrivacyPolicy::MASKED_FORM_ATTRIBUTES`; the same parity test pins it.
 */
export const MASKED_FORM_ATTRIBUTES = Object.freeze([
  'analytics',
  'auto_save',
  'enable_ip_tracking',
  'enable_partial_submissions',
  'save_for_later',
])

export const PRESET_STANDARD = 'standard'
export const PRESET_PROTECTED = 'protected'

export const isProtectedPreset = form => form?.privacy_preset === PRESET_PROTECTED
