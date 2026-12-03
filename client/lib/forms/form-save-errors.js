import {
  ANALYTICS_PROVIDERS as ANALYTICS_PROVIDER_LIST,
  isValidTrackingId,
  normalizeTrackingId,
  providerNeedsOwnerScripts,
} from './form-analytics.js'

/**
 * Normalises a 422 validation payload from `PUT /open/forms/{id}` into a
 * structure the save-error modal can render and navigate.
 *
 * Formy's `FormPropertiesRule` reports per-field problems under
 * `properties.{index}` / `properties.{index}.{path}` keys (see
 * `api/app/Rules/FormPropertiesRule.php`), which the raw modal used to dump as
 * an unordered list of first-messages — the user could not tell *which* field
 * was broken. Grouping by field index lets the modal name the field and jump
 * straight to its settings panel.
 *
 * This module is deliberately i18n-free: it returns raw data (nullable names,
 * root keys, indices) and the component supplies every user-facing string via
 * `useI18n()`. That keeps it pure, unit-testable, and Hebrew-first by
 * construction — there is no English to leak into the UI.
 *
 * Unlike upstream OpnForm there is no `computed_variables` dimension: Formy
 * models computed fields as ordinary `properties` entries, so those errors fall
 * into `fieldGroups` naturally.
 */

/**
 * Umbrella messages the backend attaches to the `properties` key to say
 * "something below failed". They carry no information once the per-field
 * messages are shown, so we drop them rather than render a mystery bullet.
 * Both Hebrew source strings and their English fallbacks are listed because
 * the API localises these messages per request locale.
 */
const AGGREGATE_MESSAGES = new Set([
  'מאפייני הטופס אינם תקינים.',
  'Invalid form properties.',
  'One or more properties have validation errors.',
  'השינוי ישאיר חישוב או הפניה לשדה או לעמוד שאינם תקינים. יש לעדכן את הכללים התלויים בהם באותו שינוי.',
  'The change would leave an invalid calculation or field/page reference. Update its dependent rules in the same change.',
])

const ANALYTICS_PROVIDERS = new Set(ANALYTICS_PROVIDER_LIST)

const GENERAL_SETTING_ROOTS = new Set([
  'title',
  'tags',
  'visibility',
])

const DESIGN_SETTING_ROOTS = new Set([
  'language',
  'font_family',
  'theme',
  'presentation_style',
  'width',
  'size',
  'text_size',
  'layout_rtl',
  'border_radius',
  'dark_mode',
  'color',
  'uppercase_labels',
  'no_branding',
  'transparent_background',
  'logo_picture',
  'logo_settings',
  'cover_picture',
  'cover_settings',
  'settings',
  'show_progress_bar',
  'confetti_on_submission',
  'auto_focus',
])

const SUBMISSION_SETTING_ROOTS = new Set([
  'submit_button_text',
  're_fillable',
  're_fill_button_text',
  'submitted_text',
  'redirect_url',
  'ending_rules',
  'database_fields_update',
  'editable_submissions',
  'editable_submissions_button_text',
  'success_template',
  'success_cta_text',
  'success_cta_url',
  'auto_save',
  'save_for_later',
  'enable_partial_submissions',
  'enable_ip_tracking',
  'require_signer_identity_verification',
  'signing_document_type',
  'signing_evidence_profile',
  'signing_evidence_purpose',
  'signing_signer_capacity',
  'submission_retention_value',
  'submission_retention_unit',
  'translations',
  'pdf_settings',
])

const PRIVACY_SETTING_ROOTS = new Set([
  'privacy_preset',
  'privacy_retention_justification',
  'privacy_retention_owner',
])

const SECURITY_SETTING_ROOTS = new Set([
  'password',
  'closes_at',
  'closed_text',
  'max_submissions_count',
  'max_submissions_reached_text',
  'use_captcha',
  'captcha_provider',
])

const SEO_SETTING_ROOTS = new Set([
  'can_be_indexed',
  'seo_meta',
  'slug',
  'custom_domain',
])

const TECHNICAL_MESSAGE_PATTERN = new RegExp(
  [
    '(?:analytics|seo_meta|pdf_settings|cover_settings|logo_settings|settings|properties)(?:\\.[A-Za-z0-9_]+)+',
    '\\b(?:meta_pixel|google_analytics)\\b',
    '\\b(?:SQLSTATE|ValidationException|QueryException|stack trace)\\b',
  ].join('|'),
  'i',
)

const RECOVERY_CONTROL_ALIASES = {
  analytics: 'analytics.provider',
  cover_settings: 'cover_picture',
  'cover_settings.focal_point': 'cover_picture',
  'cover_settings.focal_point.x': 'cover_picture',
  'cover_settings.focal_point.y': 'cover_picture',
  'cover_settings.brightness': 'cover_picture',
  'cover_settings.height': 'cover_picture',
  'cover_settings.zoom': 'cover_picture',
  'cover_settings.overlay': 'cover_picture',
  logo_settings: 'logo_picture',
  'logo_settings.size': 'logo_picture',
  'logo_settings.align': 'logo_picture',
  pdf_settings: 'pdf_enabled',
  'pdf_settings.enabled': 'pdf_enabled',
  'pdf_settings.attach_to_owner_email': 'pdf_attach_to_emails',
  'pdf_settings.attach_to_respondent_email': 'pdf_attach_to_emails',
  'pdf_settings.show_on_thank_you': 'pdf_show_on_thank_you',
  'pdf_settings.include_signature_certificate': 'pdf_include_signature_certificate',
  'pdf_settings.include_hidden_fields': 'pdf_include_hidden_fields',
  'pdf_settings.include_in_webhooks': 'pdf_include_in_webhooks',
  presentation_style: 'presentation_style_switch',
  seo_meta: 'page_title',
  'seo_meta.page_title': 'page_title',
  'seo_meta.page_description': 'page_description',
  'seo_meta.page_thumbnail': 'page_thumbnail',
  'seo_meta.page_favicon': 'page_favicon',
}

const AUTOMATIC_REPAIR_TARGETS = {
  description: {
    repairKey: 'description',
    sectionKey: 'general',
  },
  language: {
    repairKey: 'language',
    sectionKey: 'design',
  },
  font_family: {
    repairKey: 'font_family',
    sectionKey: 'design',
  },
  layout_rtl: {
    repairKey: 'layout_rtl',
    sectionKey: 'design',
  },
  uppercase_labels: {
    repairKey: 'uppercase_labels',
    sectionKey: 'design',
  },
  'seo_meta.site_name': {
    repairKey: 'seo_meta.site_name',
    sectionKey: 'seo_meta',
  },
  settings: {
    repairKey: 'settings',
    sectionKey: 'settings',
  },
  translations: {
    repairKey: 'translations',
    sectionKey: 'submission',
  },
}

function normalizeMessages(messages) {
  const values = Array.isArray(messages) ? messages : [messages]

  return values
    .filter(message => message !== null && message !== undefined)
    .map(message => String(message).trim())
    .filter(message => message.length > 0 && !AGGREGATE_MESSAGES.has(message))
}

function addUniqueMessages(target, messages) {
  messages.forEach((message) => {
    if (!target.includes(message)) {
      target.push(message)
    }
  })
}

function isEditableItem(item) {
  return Boolean(item && typeof item === 'object' && !Array.isArray(item))
}

/**
 * Which settings surface the user should land on. Formy's field sidebar has no
 * tabs today, but logic errors live behind the logic editor, so we keep the
 * hint in the payload for the caller to act on.
 */
function fieldTargetTab(errorPath) {
  return errorPath === 'logic' || (typeof errorPath === 'string' && errorPath.startsWith('logic.'))
    ? 'logic'
    : 'options'
}

function resolveGeneralErrorTarget(errorKey) {
  const rootKey = errorKey.split('.')[0]
  const automaticRepair = AUTOMATIC_REPAIR_TARGETS[errorKey]
  if (automaticRepair) {
    return {
      surface: 'repair',
      fieldName: errorKey,
      repairKey: automaticRepair.repairKey,
      sectionKey: automaticRepair.sectionKey,
      actionLabelKey: 'editor.save_errors.fix_and_retry',
    }
  }

  const baseTarget = {
    fieldName: RECOVERY_CONTROL_ALIASES[errorKey] || errorKey,
  }

  if (GENERAL_SETTING_ROOTS.has(rootKey)) {
    return {
      ...baseTarget,
      surface: 'settings',
      tab: 'general',
      sectionKey: 'general',
      actionLabelKey: 'editor.save_errors.open_general',
    }
  }

  if (DESIGN_SETTING_ROOTS.has(rootKey)) {
    return {
      ...baseTarget,
      surface: 'editor',
      tab: 'design',
      sectionKey: 'design',
      actionLabelKey: 'editor.save_errors.open_design',
    }
  }

  if (SUBMISSION_SETTING_ROOTS.has(rootKey)) {
    return {
      ...baseTarget,
      surface: 'settings',
      tab: 'submission',
      sectionKey: rootKey === 'pdf_settings' ? 'pdf_settings' : 'submission',
      actionLabelKey: 'editor.save_errors.open_submission',
    }
  }

  if (PRIVACY_SETTING_ROOTS.has(rootKey)) {
    return {
      ...baseTarget,
      surface: 'settings',
      tab: 'privacy',
      sectionKey: 'privacy',
      actionLabelKey: 'editor.save_errors.open_privacy',
    }
  }

  if (SECURITY_SETTING_ROOTS.has(rootKey)) {
    return {
      ...baseTarget,
      surface: 'settings',
      tab: 'security',
      sectionKey: 'security',
      actionLabelKey: 'editor.save_errors.open_security',
    }
  }

  if (SEO_SETTING_ROOTS.has(rootKey)) {
    return {
      ...baseTarget,
      surface: 'settings',
      tab: 'seo',
      sectionKey: rootKey === 'custom_domain' || rootKey === 'slug' ? rootKey : 'seo_meta',
      actionLabelKey: 'editor.save_errors.open_seo',
    }
  }

  if (rootKey === 'analytics') {
    return {
      ...baseTarget,
      surface: 'settings',
      tab: 'analytics',
      sectionKey: 'analytics',
      actionLabelKey: 'editor.save_errors.open_analytics',
    }
  }

  if (rootKey === 'custom_code' || rootKey === 'custom_css') {
    return {
      ...baseTarget,
      surface: 'settings',
      tab: 'custom-code',
      sectionKey: 'custom_code',
      actionLabelKey: 'editor.save_errors.open_custom_code',
    }
  }

  if (rootKey === 'properties') {
    return {
      ...baseTarget,
      surface: 'editor',
      tab: 'build',
      sectionKey: 'properties',
      actionLabelKey: 'editor.save_errors.open_fields',
    }
  }

  return null
}

function resolveGeneralErrorMessage(errorKey, formData) {
  if (errorKey === 'analytics.provider' && providerNeedsOwnerScripts(formData?.analytics?.provider)) {
    return {
      messageKey: 'editor.save_errors.analytics_gtm_custom_domain_only',
      messageParams: {},
    }
  }

  if (errorKey === 'analytics.provider') {
    return {
      messageKey: 'editor.save_errors.analytics_provider_invalid',
      messageParams: {},
    }
  }

  if (errorKey !== 'analytics.tracking_id') return null

  const provider = formData?.analytics?.provider
  const trackingId = formData?.analytics?.tracking_id
  const isMissing = typeof trackingId !== 'string' || trackingId.trim() === ''

  return {
    messageKey: isMissing
      ? 'editor.save_errors.analytics_tracking_required'
      : trackingFormatMessageKey(provider),
    messageParams: {
      providerLabelKey: ANALYTICS_PROVIDERS.has(provider)
        ? `forms.stats.settings.providers.${provider}`
        : 'forms.stats.settings.provider_label',
    },
  }
}

export function isTechnicalFormSaveMessage(message) {
  return typeof message === 'string' && TECHNICAL_MESSAGE_PATTERN.test(message)
}

function trackingFormatMessageKey(provider) {
  return ANALYTICS_PROVIDERS.has(provider)
    ? `editor.save_errors.analytics_tracking_format.${provider}`
    : 'editor.save_errors.analytics_tracking_invalid'
}

const LEGACY_TRACKING_ID_PATTERN = /^[A-Za-z0-9\-_.]{1,50}$/

/**
 * `strict` adds what the public page needs to load the setting: each
 * provider's id in its own shape, and Google Tag Manager only on the form's
 * custom domain (or, with `selfHostedCustomCode`, on an instance that runs
 * custom code anywhere). The settings tab asks for it; a save does not, so a
 * setting stored before these rules never stops other edits. The server
 * judges a changed setting the same way.
 */
export function getFormSavePreflightIssues(formData, { strict = false, selfHostedCustomCode = false } = {}) {
  const analytics = formData?.analytics
  if (!analytics || typeof analytics !== 'object' || Array.isArray(analytics)) {
    return []
  }

  const provider = analytics.provider
  if (!provider) return []

  if (!ANALYTICS_PROVIDERS.has(provider)) {
    return [{
      key: 'analytics.provider',
      messageKey: 'editor.save_errors.analytics_provider_invalid',
      messageParams: {},
    }]
  }

  if (strict && providerNeedsOwnerScripts(provider) && !formData.custom_domain && !selfHostedCustomCode) {
    return [{
      key: 'analytics.provider',
      messageKey: 'editor.save_errors.analytics_gtm_custom_domain_only',
      messageParams: {},
    }]
  }

  const trackingId = analytics.tracking_id
  const providerLabelKey = `forms.stats.settings.providers.${provider}`

  if (typeof trackingId !== 'string' || trackingId.trim() === '') {
    return [{
      key: 'analytics.tracking_id',
      messageKey: 'editor.save_errors.analytics_tracking_required',
      messageParams: { providerLabelKey },
    }]
  }

  const validId = strict
    ? isValidTrackingId(provider, normalizeTrackingId(provider, trackingId))
    : LEGACY_TRACKING_ID_PATTERN.test(trackingId.trim())
  if (!validId) {
    return [{
      key: 'analytics.tracking_id',
      messageKey: strict ? trackingFormatMessageKey(provider) : 'editor.save_errors.analytics_tracking_invalid',
      messageParams: { providerLabelKey },
    }]
  }

  return []
}

function truncateUnicode(value, maxLength) {
  return Array.from(value).slice(0, maxLength).join('')
}

export function repairNonEditableFormSaveField(formData, repairKey) {
  if (!formData || typeof formData !== 'object') return false

  switch (repairKey) {
    case 'description':
      formData.description = typeof formData.description === 'string'
        ? truncateUnicode(formData.description, 2000)
        : null
      return true
    case 'language':
      formData.language = 'he'
      return true
    case 'font_family':
      formData.font_family = null
      return true
    case 'layout_rtl':
      formData.layout_rtl = true
      return true
    case 'uppercase_labels':
      formData.uppercase_labels = false
      return true
    case 'settings':
      formData.settings = {}
      return true
    case 'translations':
      formData.translations = {}
      return true
    case 'seo_meta.site_name': {
      if (!formData.seo_meta || typeof formData.seo_meta !== 'object' || Array.isArray(formData.seo_meta)) {
        formData.seo_meta = {}
      }
      formData.seo_meta.site_name = typeof formData.seo_meta.site_name === 'string'
        ? truncateUnicode(formData.seo_meta.site_name, 255)
        : null
      return true
    }
    default:
      return false
  }
}

export function isFormRevisionFailure(error) {
  const status = Number(error?.response?.status || error?.status || error?.statusCode)
  const code = error?.data?.code ?? error?.response?._data?.code
  return [409, 412, 428].includes(status) || code === 'form_revision_invalid'
}

export function classifyFormSaveFailure(error, options = {}) {
  const status = Number(error?.response?.status || error?.status || error?.statusCode) || null
  const isOnline = options.isOnline !== false

  if (error?.message === 'invalid_save_response') {
    return {
      kind: 'unconfirmed',
      messageKey: 'editor.save_errors.failure_unconfirmed',
      canRetry: false,
      action: 'review_saved',
      actionLabelKey: 'editor.save_errors.review_saved',
    }
  }

  if (error?.message === 'workspace_unresolved') {
    return {
      kind: 'workspace',
      messageKey: 'editor.save_errors.failure_workspace',
      canRetry: true,
    }
  }

  if (isFormRevisionFailure(error)) {
    return {
      kind: 'conflict',
      messageKey: 'editor.save_errors.failure_conflict',
      canRetry: false,
      action: 'review_latest',
      actionLabelKey: 'editor.save_errors.review_latest',
    }
  }

  if (!isOnline) {
    return {
      kind: 'offline',
      messageKey: 'editor.save_errors.failure_offline',
      canRetry: true,
    }
  }

  if (status === 404) {
    return {
      kind: 'form_missing',
      messageKey: 'editor.save_errors.failure_form_missing',
      canRetry: false,
      action: 'forms',
      actionLabelKey: 'editor.save_errors.back_to_forms',
    }
  }

  if (status === 403) {
    return {
      kind: 'permission',
      messageKey: 'editor.save_errors.failure_permission',
      canRetry: false,
      action: 'forms',
      actionLabelKey: 'editor.save_errors.back_to_forms',
    }
  }

  if (status === 408 || status === 504) {
    return {
      kind: 'timeout',
      messageKey: 'editor.save_errors.failure_timeout',
      canRetry: true,
    }
  }

  if (status === 413) {
    return {
      kind: 'payload_too_large',
      messageKey: 'editor.save_errors.failure_too_large',
      canRetry: false,
    }
  }

  if (status === 429) {
    return {
      kind: 'rate_limited',
      messageKey: 'editor.save_errors.failure_rate_limited',
      canRetry: true,
    }
  }

  if (status && status >= 500) {
    return {
      kind: 'server',
      messageKey: 'editor.save_errors.failure_server',
      canRetry: true,
    }
  }

  if (!status) {
    return {
      kind: 'network',
      messageKey: 'editor.save_errors.failure_network',
      canRetry: true,
    }
  }

  return {
    kind: 'unknown',
    messageKey: 'editor.save_errors.failure_unknown',
    canRetry: true,
  }
}

export function normalizeFormSaveErrors(validationResponse, properties = [], formData = {}) {
  const fieldGroupsByIndex = new Map()
  const generalErrorsByKey = new Map()
  const responseErrors = validationResponse?.errors
  const safeProperties = Array.isArray(properties) ? properties : []
  const failure = validationResponse?.failure ?? null

  if (responseErrors && typeof responseErrors === 'object' && !Array.isArray(responseErrors)) {
    Object.entries(responseErrors).forEach(([key, rawMessages]) => {
      const messages = normalizeMessages(rawMessages)
      if (messages.length === 0) {
        return
      }

      const propertyMatch = key.match(/^properties\.(\d+)(?:\.(.+))?$/)
      if (propertyMatch) {
        const fieldIndex = Number(propertyMatch[1])
        const errorPath = propertyMatch[2] || null
        const field = safeProperties[fieldIndex]

        if (!fieldGroupsByIndex.has(fieldIndex)) {
          fieldGroupsByIndex.set(fieldIndex, {
            key: `property:${fieldIndex}`,
            fieldIndex,
            fieldId: field?.id ?? null,
            fieldName: field?.name || null,
            fieldType: field?.type ?? null,
            messages: [],
            targetTab: fieldTargetTab(errorPath),
            canNavigate: isEditableItem(field),
          })
        } else if (fieldTargetTab(errorPath) === 'logic') {
          fieldGroupsByIndex.get(fieldIndex).targetTab = 'logic'
        }

        addUniqueMessages(fieldGroupsByIndex.get(fieldIndex).messages, messages)
        return
      }

      if (!generalErrorsByKey.has(key)) {
        const target = resolveGeneralErrorTarget(key)
        const messageConfig = resolveGeneralErrorMessage(key, formData)
        generalErrorsByKey.set(key, {
          key,
          rootKey: key.split('.')[0],
          sectionKey: target?.sectionKey ?? key.split('.')[0],
          messages: [],
          target,
          ...messageConfig,
        })
      }

      addUniqueMessages(generalErrorsByKey.get(key).messages, messages)
    })
  }

  const fieldGroups = Array.from(fieldGroupsByIndex.values()).sort((a, b) => a.fieldIndex - b.fieldIndex)
  const generalErrors = Array.from(generalErrorsByKey.values())
  const issueCount = fieldGroups.length + generalErrors.length

  return {
    fieldGroups,
    generalErrors,
    issueCount,
    fieldCount: fieldGroups.length,
    fallbackMessage: issueCount === 0 && !failure
      ? validationResponse?.message || null
      : null,
    failure,
  }
}
