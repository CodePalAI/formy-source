export const SUBMISSION_VERSION = Symbol('formy.submissionVersion')
export const MAX_SUBMISSION_SELECTION = 500

export class SubmissionVersionError extends Error {
  constructor(code = 'submission_version_invalid') {
    super('A matching reviewed response version is required.')
    this.name = 'SubmissionVersionError'
    this.code = code
  }
}

const positive = value => Number.isSafeInteger(value) && value > 0
const uuid = value => typeof value === 'string'
  && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value)

/**
 * Whether every response to this form is a new one: no edit links and no
 * server-side partial drafts, so nothing a respondent sends can land on a
 * stored response. For such a form, response-version bookkeeping can only
 * ever stop a new response, never protect an existing one.
 */
export function formResponsesAreAlwaysNew(form) {
  return form?.editable_submissions !== true && form?.enable_partial_submissions !== true
}

export function reviewedSubmissionForm(form) {
  if (!positive(form?.id) || !positive(form?.definition_revision)) {
    throw new SubmissionVersionError('submission_version_missing')
  }
  return Object.freeze({ formId: form.id, formRevision: form.definition_revision })
}

export function attachSubmissionVersion(row, resource) {
  return {
    ...row,
    [SUBMISSION_VERSION]: Object.freeze({
      id: resource?.id,
      form_id: resource?.form_id,
      form_revision: resource?.form_revision,
      submission_revision: resource?.submission_revision,
      etag: resource?.etag,
    }),
  }
}

export function ownerSubmissionVersion(formId, resource) {
  if (!positive(formId) || resource?.form_id !== formId || !positive(resource?.id)
    || !positive(resource?.form_revision) || !positive(resource?.submission_revision)
    || resource?.etag !== `"submission-${formId}-${resource.id}-v${resource.submission_revision}"`) {
    throw new SubmissionVersionError()
  }
  return Object.freeze({
    formId,
    formRevision: resource.form_revision,
    submissionId: resource.id,
    revision: resource.submission_revision,
    etag: resource.etag,
  })
}

export function reviewedOwnerSubmission(form, row) {
  const reviewed = reviewedSubmissionForm(form)
  const version = ownerSubmissionVersion(reviewed.formId, row?.[SUBMISSION_VERSION])
  if (version.formRevision !== reviewed.formRevision || version.submissionId !== row?.id) {
    throw new SubmissionVersionError('submission_version_conflict')
  }
  return version
}

export function ownerSubmissionPayload(version, answers = {}) {
  ownerSubmissionVersion(version?.formId, {
    form_id: version?.formId, id: version?.submissionId,
    form_revision: version?.formRevision, submission_revision: version?.revision, etag: version?.etag,
  })
  return {
    ...answers,
    expected_form_revision: version.formRevision,
    expected_submission_revision: version.revision,
  }
}

export function confirmOwnerSubmission(response, base) {
  let version
  try {
    version = ownerSubmissionVersion(base.formId, response?.data)
  } catch (error) {
    if (!(error instanceof SubmissionVersionError)) throw error
    throw new SubmissionVersionError('submission_save_unconfirmed')
  }
  if (response?.type !== 'success' || version.submissionId !== base.submissionId
    || version.formRevision !== base.formRevision || version.revision < base.revision) {
    throw new SubmissionVersionError('submission_save_unconfirmed')
  }
  return response
}

export function reviewedSubmissionSelection(form, rows) {
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > MAX_SUBMISSION_SELECTION) {
    throw new SubmissionVersionError()
  }
  const versions = rows.map(row => reviewedOwnerSubmission(form, row))
  const ids = versions.map(version => version.submissionId)
  if (new Set(ids).size !== ids.length) throw new SubmissionVersionError()
  return Object.freeze({
    ...reviewedSubmissionForm(form),
    submissionIds: Object.freeze(ids),
    revisions: Object.freeze(Object.fromEntries(versions.map(version => [version.submissionId, version.revision]))),
  })
}

export function submissionSelectionPayload(selection) {
  const ids = selection?.submissionIds
  const revisions = selection?.revisions
  if (!positive(selection?.formId) || !positive(selection?.formRevision)
    || !Array.isArray(ids) || ids.length < 1 || ids.length > MAX_SUBMISSION_SELECTION
    || ids.some(id => !positive(id)) || new Set(ids).size !== ids.length
    || !revisions || typeof revisions !== 'object' || Array.isArray(revisions)
    || Object.keys(revisions).length !== ids.length || ids.some(id => !positive(revisions[id]))) {
    throw new SubmissionVersionError('submission_version_missing')
  }
  return {
    submissionIds: [...ids],
    expected_form_revision: selection.formRevision,
    expected_submission_revisions: { ...revisions },
  }
}

export function confirmSubmissionDeletion(response, selection) {
  const deleted = response?.deleted_submission_ids
  const expected = selection.submissionIds
  if (response?.type !== 'success' || response?.form_revision !== selection.formRevision
    || !Array.isArray(deleted) || deleted.length !== expected.length
    || new Set(deleted).size !== deleted.length || deleted.some(id => !positive(id) || !expected.includes(id))) {
    throw new SubmissionVersionError('submission_save_unconfirmed')
  }
  return response
}

export function newPublicSubmissionVersion(form) {
  return Object.freeze({
    ...reviewedSubmissionForm(form), submissionHash: null, revision: null, etag: null,
  })
}

// How long this browser repeats a send under its key, from the first try. The
// server keeps a key for seven days (PublicSendKey::LIFETIME_DAYS); the day
// between covers a device clock that is off and the server's daily prune.
// See "Repeated sends" in docs/development/submission-revisions.mdx.
export const SEND_KEY_LIFETIME_MS = 6 * 24 * 60 * 60 * 1000
export const MAX_SEND_ATTEMPT = 10000

const validSendKey = version => version?.sendKey == null
  ? version?.sendAttempt == null && version?.sendFirstAt == null
  : uuid(version.sendKey) && positive(version.sendAttempt) && version.sendAttempt <= MAX_SEND_ATTEMPT
    && positive(version.sendFirstAt)

/**
 * A random version-4 UUID. `crypto.randomUUID` exists only in a secure
 * context, which a form embedded in an http:// page is not; the key is
 * a capability (a repeat is answered with the stored response), so it
 * is never drawn from Math.random. Null, and the send goes unkeyed, where
 * the browser has no crypto at all.
 */
export function newSendKey() {
  const crypto = globalThis.crypto
  if (typeof crypto?.randomUUID === 'function') return crypto.randomUUID()
  if (typeof crypto?.getRandomValues !== 'function') return null
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/** Whether a send may still be repeated under the version's key. */
export function sendKeyUsable(version, now = Date.now()) {
  return version?.sendKey != null && validSendKey(version) && version.sendAttempt < MAX_SEND_ATTEMPT
    && now - version.sendFirstAt < SEND_KEY_LIFETIME_MS
}

export function withoutSendKey(version) {
  if (version?.sendKey === undefined && version?.sendAttempt === undefined && version?.sendFirstAt === undefined) {
    return version
  }
  const rest = { ...version }
  delete rest.sendKey
  delete rest.sendAttempt
  delete rest.sendFirstAt
  return Object.freeze(rest)
}

/**
 * The version a send goes out under: the next try of the key it already has,
 * or the first try of a new key. Every try of one send carries its key, so a
 * try whose reply was lost is repeated rather than stored twice.
 */
export function nextSendAttempt(version, { now = Date.now(), newKey = newSendKey } = {}) {
  if (sendKeyUsable(version, now)) {
    return Object.freeze({ ...version, sendAttempt: version.sendAttempt + 1 })
  }
  const sendKey = newKey()
  const rest = withoutSendKey(version)
  return sendKey === null ? rest : Object.freeze({ ...rest, sendKey, sendAttempt: 1, sendFirstAt: now })
}

export function publicSubmissionVersion(form, resource, expectedHash = null) {
  const reviewed = reviewedSubmissionForm(form)
  const hash = resource?.submission_hash ?? resource?.submission_id
  if (!uuid(hash) || (expectedHash !== null && hash !== expectedHash)
    || resource?.form_revision !== reviewed.formRevision || !positive(resource?.submission_revision)
    || resource?.etag !== `"response-${hash}-v${resource.submission_revision}"`) {
    throw new SubmissionVersionError()
  }
  return Object.freeze({
    ...reviewed, submissionHash: hash, revision: resource.submission_revision, etag: resource.etag,
  })
}

export function publicSubmissionPayload(version, answers = {}) {
  if (!positive(version?.formId) || !positive(version?.formRevision)
    || (version.submissionHash === null
      ? version.revision !== null || version.etag !== null
      : !uuid(version.submissionHash) || !positive(version.revision)
        || version.etag !== `"response-${version.submissionHash}-v${version.revision}"`)
    || !validSendKey(version)) {
    throw new SubmissionVersionError('submission_version_missing')
  }
  return {
    ...answers,
    submission_id: version.submissionHash,
    submission_hash: version.submissionHash,
    expected_form_revision: version.formRevision,
    expected_submission_revision: version.revision,
    ...(version.sendKey != null ? { send_key: version.sendKey, send_attempt: version.sendAttempt } : {}),
  }
}

export function confirmPublicSubmission(response, base, { partial = false } = {}) {
  if (base.submissionHash === null && response?.type === 'success'
    && response?.processing_status === 'saved' && response?.submission_target === 'matched'
    && response?.submission_status === (partial ? 'partial' : 'completed')
    && response?.form_revision === base.formRevision
    && response?.submission_revision == null && response?.submission_id == null
    && response?.submission_hash == null && response?.etag == null) {
    // Confirmed: the next send is a new one, under a key of its own.
    return withoutSendKey(base)
  }
  if (!partial && base.submissionHash === null && response?.type === 'success'
    && response?.processing_status === 'accepted' && response?.form_revision === base.formRevision
    && response?.submission_revision == null && response?.submission_id == null
    && response?.submission_hash == null && response?.etag == null) {
    return null
  }
  let version
  try {
    version = publicSubmissionVersion(
      { id: base.formId, definition_revision: base.formRevision }, response, base.submissionHash,
    )
  } catch (error) {
    if (!(error instanceof SubmissionVersionError)) throw error
    throw new SubmissionVersionError('submission_save_unconfirmed')
  }
  if (response?.type !== 'success' || response?.processing_status !== 'saved'
    || response?.submission_status !== (partial ? 'partial' : 'completed')
    || (base.revision !== null && version.revision < base.revision)) {
    throw new SubmissionVersionError('submission_save_unconfirmed')
  }
  return version
}

export function submissionFailureKind(error) {
  const code = error?.data?.code ?? error?.code
  const status = error?.statusCode ?? error?.status ?? error?.response?.status
  // Refused before anything is stored, with a countdown to try again. Counted
  // as "may have landed", the retry after the countdown was refused as well.
  if (code === 'evidence_unavailable') return 'rejected'
  // A 503 is never the answer of a request that ran. The API sends one only
  // before it stores anything, and the load balancer and the CDN send one when
  // no API task is serving -- a deploy, or the writers drained for a re-seal.
  // Counted as "may have landed", it left the respondent behind "do not send
  // it again" for a response that was never stored. A 502 or 504 can follow
  // a request that ran, so those still may have landed.
  if (status === 503) return 'rejected'
  if (code === 'submission_save_unconfirmed' || !status && !(error instanceof SubmissionVersionError)
    || status >= 500) return 'unconfirmed'
  if (error instanceof SubmissionVersionError || [409, 412, 428].includes(status)
    || typeof code === 'string' && /^(submission|form)_revision_/.test(code)) return 'conflict'
  return 'rejected'
}
