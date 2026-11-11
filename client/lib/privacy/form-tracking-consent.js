/**
 * Respondent consent for a form owner's own tracking scripts.
 *
 * Deliberately separate from `cookie-consent.js`. That file records what a
 * visitor agreed to let *Formy* run on Formy's own pages. This one records
 * what a respondent agreed to let *a form owner* run on that owner's form.
 * They are different controllers processing for different purposes, so
 * agreeing to one cannot stand in for the other, and Formy's banner is not
 * even rendered on the public form route (`app.vue` gates it behind
 * `v-if="!isPublicFormPage"`).
 *
 * A form carries at most one provider, so the respondent faces one honest
 * question rather than a category matrix they cannot evaluate on someone
 * else's site. Consent is therefore a single boolean, scoped to one form.
 *
 * Everything here fails closed: an unparseable, unversioned, foreign-form or
 * wrong-shaped record normalizes to `null`, and `null` means no scripts.
 */
export const FORM_TRACKING_CONSENT_VERSION = 1

const STORAGE_PREFIX = 'formy_form_tracking_consent'

/**
 * Providers a form can configure, mapped to the sentence a respondent reads.
 * Keep in sync with `FormAnalyticsScript.vue`. An unknown provider has no
 * entry, which means no prompt and therefore no consent and no script.
 */
export const TRACKING_PROVIDER_LABELS = {
  google_analytics: 'Google Analytics',
  meta_pixel: 'Meta Pixel',
  gtm: 'Google Tag Manager',
}

export function isSupportedTrackingProvider(provider) {
  return typeof provider === 'string' && Object.hasOwn(TRACKING_PROVIDER_LABELS, provider)
}

export function trackingConsentStorageKey(formId) {
  if (formId === null || formId === undefined || formId === '') return null
  return `${STORAGE_PREFIX}:${formId}`
}

/**
 * Reject anything that is not exactly the record we wrote, for the form we are
 * asking about. `granted` must be a real boolean: a truthy string from a
 * hand-edited store is not a decision a person made.
 */
export function normalizeTrackingConsent(value, formId) {
  if (!value || typeof value !== 'object') return null
  if (value.version !== FORM_TRACKING_CONSENT_VERSION) return null
  if (typeof value.granted !== 'boolean') return null
  if (String(value.form_id ?? '') !== String(formId ?? '')) return null

  return {
    version: FORM_TRACKING_CONSENT_VERSION,
    form_id: String(value.form_id),
    granted: value.granted,
    updated_at: typeof value.updated_at === 'string' ? value.updated_at : null,
  }
}

export function buildTrackingConsent(formId, granted) {
  return {
    version: FORM_TRACKING_CONSENT_VERSION,
    form_id: String(formId),
    granted: granted === true,
    updated_at: new Date().toISOString(),
  }
}

export function readTrackingConsent(storage, formId) {
  const key = trackingConsentStorageKey(formId)
  if (!key || !storage) return null

  try {
    const raw = storage.getItem(key)
    if (!raw) return null
    return normalizeTrackingConsent(JSON.parse(raw), formId)
  } catch {
    return null
  }
}

export function writeTrackingConsent(storage, formId, granted) {
  const key = trackingConsentStorageKey(formId)
  if (!key) return null

  // The record is built whether or not it can be stored. On iOS Safari with
  // cookies blocked there is no storage at all, and returning null there would
  // mean the Accept button visibly does nothing: the decision would not be
  // held even in memory, so the prompt would sit there being clicked. The
  // respondent said yes, so their choice applies to this visit; it simply does
  // not survive it, and they are asked again next time.
  const record = buildTrackingConsent(formId, granted)
  if (!storage) return record

  try {
    storage.setItem(key, JSON.stringify(record))
  } catch {
    // A full or blocked store must not break the form. The decision simply
    // does not persist, and the respondent is asked again next visit — which
    // errs toward asking rather than toward tracking.
    return record
  }
  return record
}

/**
 * The single decision point. Scripts run only when a respondent actively said
 * yes, for this form, in a record we recognise.
 *
 * `embedded` fails closed on purpose. Inside an iframe the surrounding page
 * belongs to the form owner and may run its own consent management, which we
 * can neither see nor verify, and a bottom-anchored prompt in a short embed is
 * not a fair way to ask. Not tracking is the recoverable mistake.
 */
export function shouldRunOwnerTracking({ provider, consent, embedded = false } = {}) {
  if (!isSupportedTrackingProvider(provider)) return false
  if (embedded) return false
  return consent?.granted === true
}

/**
 * Ask only when there is something to ask about and no decision on record.
 */
export function shouldAskForTrackingConsent({ provider, consent, embedded = false } = {}) {
  if (!isSupportedTrackingProvider(provider)) return false
  if (embedded) return false
  return consent === null
}
