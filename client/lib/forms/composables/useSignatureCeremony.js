import { ref, computed } from 'vue'

/**
 * Collects the signer's intent-to-sign consent and a timeline of their signing
 * journey ("what the user went through until they signed"), so the public form
 * submission can carry an `signature_consent` record and a
 * `signature_audit_trail` event list alongside the answers.
 *
 * The server ({@link app/Services/Signature/SignatureEvidenceBuilder.php})
 * validates, sanitises and hash-chains these before persisting them — and only
 * for signed submissions. This composable is the producer side of that
 * contract: it never decides legal weight, it just records what happened in the
 * browser. Client timestamps are claims only; the server stamps the
 * authoritative instants.
 *
 * Provided by `OpenCompleteForm` under the {@link SIGNATURE_CEREMONY_KEY}
 * injection key and consumed by `SignatureInput`. When absent (editor preview,
 * read-only/submission modals) the signature input behaves exactly as before —
 * no consent gating, no recording — so non-live contexts are untouched.
 */

export const SIGNATURE_CEREMONY_KEY = 'signatureCeremony'

/** Current Hebrew-first disclosure wording version. Bump when the copy changes. */
export const DISCLOSURE_VERSION = 'he-v2'
/** Versions both the base disclosure and its original-PDF notice together. */
export const DOCUMENT_DISCLOSURE_VERSION = 'pdf-v2'

export function createSignatureDisclosure(t, { documentBacked = false } = {}) {
  const paragraphs = [t('forms.signatureInput.consentDisclosure')]
  if (documentBacked) paragraphs.push(t('document_template.consent_disclosure'))
  return {
    paragraphs,
    text: paragraphs.join('\n'),
    version: documentBacked ? DOCUMENT_DISCLOSURE_VERSION : DISCLOSURE_VERSION,
  }
}

/** Mirrors the server whitelist in SignatureEvidenceBuilder::ALLOWED_EVENT_TYPES. */
const ALLOWED_EVENT_TYPES = new Set([
  'form_opened',
  'page_viewed',
  'document_loaded',
  'field_completed',
  'disclosure_shown',
  'consent_accepted',
  'identity_verification_sent',
  'identity_verified',
  'signature_started',
  'signature_drawn',
  'signature_cleared',
  'submission_confirmed',
  'identity_statement',
  'stamp_applied',
  'stamp_removed',
])

const MAX_AUDIT_EVENTS = 200

/**
 * Compute a lowercase hex SHA-256 of the exact disclosure text the signer was
 * shown, so we can later prove which wording they accepted. Returns null when
 * Web Crypto is unavailable (e.g. a non-secure http context) — the server
 * accepts a null hash.
 */
export async function sha256Hex(input) {
  try {
    if (typeof crypto === 'undefined' || !crypto?.subtle) return null
    const bytes = new TextEncoder().encode(String(input))
    const digest = await crypto.subtle.digest('SHA-256', bytes)
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
  } catch {
    return null
  }
}

export function useSignatureCeremony() {
  const consent = ref(null)
  const events = ref([])

  // Identity verification (email OTP). `requireIdentity` + `formSlug` are set
  // by the host form once it knows the form config; `identity` holds the
  // verified { email, token } once the signer confirms a code.
  const requireIdentity = ref(false)
  const formSlug = ref(null)
  const identity = ref(null)

  /** Configure the ceremony from the live form config (slug + identity gate). */
  const configure = ({ slug = null, requireIdentity: req = false } = {}) => {
    formSlug.value = slug
    requireIdentity.value = !!req
  }

  /** Append a whitelisted journey event with a client-side timestamp. */
  const record = (type, meta = null) => {
    if (!ALLOWED_EVENT_TYPES.has(type)) return
    if (events.value.length >= MAX_AUDIT_EVENTS) return
    const event = { type, at: new Date().toISOString() }
    if (meta && typeof meta === 'object') {
      event.meta = meta
    }
    events.value.push(event)
  }

  /**
   * Record the signer's acceptance once. Idempotent: a second signature field
   * (or a re-render) must not overwrite the original acceptance instant.
   */
  const setConsent = ({ disclosureHash = null, disclosureVersion = DISCLOSURE_VERSION, locale = null } = {}) => {
    if (consent.value?.accepted) return
    consent.value = {
      accepted: true,
      disclosure_version: disclosureVersion,
      disclosure_hash: disclosureHash,
      agreement_locale: locale,
      accepted_at: new Date().toISOString(),
    }
    record('consent_accepted', { disclosure_version: disclosureVersion })
  }

  const clearConsent = () => {
    consent.value = null
  }

  const hasConsent = computed(() => !!consent.value?.accepted)

  /**
   * Record the verified signer identity once. The token is server-issued and
   * proves the email was verified; it travels with the submission and the
   * server re-validates it before recording the identity into the evidence.
   */
  const setIdentity = ({ email = null, token = null } = {}) => {
    if (identity.value?.token || !email || !token) return
    identity.value = { email, token }
    record('identity_verified', { email })
  }

  const hasIdentity = computed(() => !!identity.value?.token)

  /** Snapshot the verified identity for the submission payload, or null. */
  const getIdentityPayload = () => (identity.value ? { ...identity.value } : null)

  /** Snapshot the consent record for the submission payload, or null. */
  const getConsentPayload = () => (consent.value ? { ...consent.value } : null)

  /** Snapshot the recorded journey for the submission payload. */
  const getAuditEvents = () => events.value.map((e) => ({ ...e }))

  // Signatures drawn over a company stamp. Each such field keeps its layers
  // here (field id => entry), sent with the final submit as
  // `signature_stamps`, and its working state, so a field that unmounts on a
  // page change comes back exactly as it was left.
  const stamps = ref({})
  const stampStates = new Map()
  const stampFields = new Map()
  // Bumped when the form starts over, so every stamp field empties itself.
  const stampResets = ref(0)

  const setStamp = (fieldId, entry) => {
    if (!fieldId) return
    const next = { ...stamps.value }
    if (entry) next[fieldId] = entry
    else delete next[fieldId]
    stamps.value = next
  }

  const getStamp = (fieldId) => stamps.value[fieldId] ?? null

  const saveStampState = (fieldId, state) => {
    if (!fieldId) return
    if (state) stampStates.set(fieldId, state)
    else stampStates.delete(fieldId)
  }

  const stampState = (fieldId) => stampStates.get(fieldId) ?? null

  /** A mounted stamp field: how to finish its pending work, and its mode. */
  const registerStampField = (fieldId, field) => {
    if (!fieldId || !field) return () => {}
    stampFields.set(fieldId, field)
    return () => {
      if (stampFields.get(fieldId) === field) stampFields.delete(fieldId)
    }
  }

  /** Finish any drawing still waiting to become an answer. */
  const flushStamps = () => {
    for (const field of stampFields.values()) {
      try {
        field.flush?.()
      } catch {
        // A field that cannot finish keeps its last answer.
      }
    }
  }

  /**
   * The stamps to send: only fields whose signature went with one. `keep`
   * (field id => boolean) leaves out a field the form will not send, such as
   * one hidden by logic or left unsigned.
   */
  const getStampPayload = (keep = null) => {
    const payload = {}
    for (const [fieldId, entry] of Object.entries(stamps.value)) {
      if (!entry || (keep && !keep(fieldId))) continue
      payload[fieldId] = { ...entry }
    }
    return Object.keys(payload).length ? payload : null
  }

  const resetStamps = () => {
    stamps.value = {}
    stampStates.clear()
    stampResets.value += 1
  }

  return {
    consent,
    events,
    requireIdentity,
    formSlug,
    identity,
    configure,
    record,
    setConsent,
    clearConsent,
    hasConsent,
    setIdentity,
    hasIdentity,
    getIdentityPayload,
    getConsentPayload,
    getAuditEvents,
    stamps,
    stampResets,
    setStamp,
    getStamp,
    saveStampState,
    stampState,
    registerStampField,
    flushStamps,
    getStampPayload,
    resetStamps,
  }
}
