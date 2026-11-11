import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  attachSubmissionVersion, confirmOwnerSubmission, confirmPublicSubmission, confirmSubmissionDeletion,
  newPublicSubmissionVersion, newSendKey, nextSendAttempt, ownerSubmissionPayload, publicSubmissionPayload,
  publicSubmissionVersion, reviewedOwnerSubmission, reviewedSubmissionSelection, SEND_KEY_LIFETIME_MS,
  sendKeyUsable, SubmissionVersionError,
} from '../../lib/forms/submission-revision.js'

const form = { id: 4, definition_revision: 7 }
const hash = '7d8a56cf-33cb-4527-8bf8-ad1e5e9234f5'
const resource = {
  id: 12, form_id: 4, form_revision: 7, submission_revision: 3, etag: '"submission-4-12-v3"',
}
const row = () => attachSubmissionVersion({ id: 12, name: 'Draft' }, resource)
const publicResult = (changes = {}) => ({
  type: 'success', processing_status: 'saved', submission_status: 'partial',
  submission_hash: hash, form_revision: 7, submission_revision: 1, etag: `"response-${hash}-v1"`,
  ...changes,
})

describe('native response preconditions', () => {
  it('freezes form and response bases outside answer data', () => {
    const data = row()
    const version = reviewedOwnerSubmission(form, data)
    expect(Object.isFrozen(version)).toBe(true)
    expect(JSON.stringify(data)).toBe('{"id":12,"name":"Draft"}')
    expect(ownerSubmissionPayload(version, { name: 'Changed' })).toEqual({
      name: 'Changed', expected_form_revision: 7, expected_submission_revision: 3,
    })
  })

  it.each([
    {}, { ...resource, etag: 'W/"submission-4-12-v3"' }, { ...resource, etag: '"submission-5-12-v3"' },
    { ...resource, submission_revision: '3' }, { ...resource, submission_revision: 0 },
    { ...resource, submission_revision: Number.MAX_SAFE_INTEGER + 1 }, { ...resource, form_revision: 6 },
  ])('refuses absent, weak, foreign or unreviewed bases', wire => {
    expect(() => reviewedOwnerSubmission(form, attachSubmissionVersion({ id: 12 }, wire))).toThrow(SubmissionVersionError)
  })

  it('does not trust answer fields as response metadata', () => {
    expect(() => reviewedOwnerSubmission(form, { ...resource })).toThrow(SubmissionVersionError)
  })

  it('freezes bounded all-or-nothing deletion selections', () => {
    const selected = reviewedSubmissionSelection(form, [row()])
    expect(selected.revisions).toEqual({ 12: 3 })
    expect(Object.isFrozen(selected.submissionIds)).toBe(true)
    expect(() => reviewedSubmissionSelection(form, [row(), row()])).toThrow(SubmissionVersionError)
    expect(() => reviewedSubmissionSelection(form, [])).toThrow(SubmissionVersionError)
    expect(() => reviewedSubmissionSelection(form, Array.from({ length: 501 }, row))).toThrow(SubmissionVersionError)
    expect(confirmSubmissionDeletion({
      type: 'success', form_revision: 7, deleted_submission_ids: [12],
    }, selected)).toHaveProperty('type', 'success')
    expect(() => confirmSubmissionDeletion({ type: 'success' }, selected)).toThrow(SubmissionVersionError)
  })

  it('rejects a wrong-target, regressed or unconfirmed update response', () => {
    const base = reviewedOwnerSubmission(form, row())
    expect(confirmOwnerSubmission({ type: 'success', data: resource }, base)).toHaveProperty('type', 'success')
    for (const data of [{}, { ...resource, id: 13 }, { ...resource, form_revision: 8 },
      { ...resource, submission_revision: 2, etag: '"submission-4-12-v2"' }]) {
      expect(() => confirmOwnerSubmission({ type: 'success', data }, base))
        .toThrow(SubmissionVersionError)
    }
  })

  it('requires the complete acknowledged public UUID and version tuple', () => {
    const fresh = newPublicSubmissionVersion(form)
    expect(publicSubmissionPayload(fresh, { name: 'Draft' })).toEqual({
      name: 'Draft', expected_form_revision: 7, expected_submission_revision: null,
      submission_id: null, submission_hash: null,
    })
    const saved = confirmPublicSubmission(publicResult(), fresh, { partial: true })
    expect(publicSubmissionPayload(saved)).toEqual({
      expected_form_revision: 7, expected_submission_revision: 1, submission_hash: hash, submission_id: hash,
    })
    expect(() => publicSubmissionPayload({ ...saved, revision: null })).toThrow(SubmissionVersionError)
    expect(() => publicSubmissionVersion(form, { submission_hash: hash })).toThrow(SubmissionVersionError)
    expect(() => confirmPublicSubmission(publicResult({ form_revision: 8 }), fresh, { partial: true }))
      .toThrow(SubmissionVersionError)
    expect(() => confirmPublicSubmission(publicResult({ submission_status: 'completed' }), fresh, { partial: true }))
      .toThrow(SubmissionVersionError)
  })

  it('accepts an honest queued admission only for a new complete response', () => {
    const fresh = newPublicSubmissionVersion(form)
    const accepted = { type: 'success', processing_status: 'accepted', form_revision: 7 }
    expect(confirmPublicSubmission(accepted, fresh)).toBeNull()
    expect(() => confirmPublicSubmission(accepted, fresh, { partial: true })).toThrow(SubmissionVersionError)
    const existing = publicSubmissionVersion(form, publicResult())
    expect(() => confirmPublicSubmission(accepted, existing)).toThrow(SubmissionVersionError)
    expect(() => confirmPublicSubmission({ ...accepted, submission_id: hash }, fresh)).toThrow(SubmissionVersionError)
  })

  it.each([true, false])('accepts a non-addressable server match without inventing a capability (partial=%s)', partial => {
    const base = newPublicSubmissionVersion(form)
    const response = {
      type: 'success', processing_status: 'saved', submission_target: 'matched', form_revision: 7,
      submission_status: partial ? 'partial' : 'completed',
    }
    expect(confirmPublicSubmission(response, base, { partial })).toEqual(base)
    expect(confirmPublicSubmission(response, base, { partial }).submissionHash).toBeNull()
    const owned = publicSubmissionVersion(form, publicResult())
    expect(() => confirmPublicSubmission(response, owned, { partial })).toThrow(SubmissionVersionError)
    expect(() => confirmPublicSubmission({ ...response, etag: 'invented' }, base, { partial })).toThrow(SubmissionVersionError)
  })
})

describe('public send keys', () => {
  const key = '11111111-1111-4111-8111-111111111111'
  const sentAt = 1_800_000_000_000

  afterEach(() => vi.unstubAllGlobals())

  it('sends every try of one send under its key, counting the tries', () => {
    const first = nextSendAttempt(newPublicSubmissionVersion(form), { now: sentAt, newKey: () => key })
    expect(first).toMatchObject({ submissionHash: null, sendKey: key, sendAttempt: 1, sendFirstAt: sentAt })
    expect(Object.isFrozen(first)).toBe(true)
    const second = nextSendAttempt(first, { now: sentAt + 1000, newKey: () => 'never used' })
    expect(second).toMatchObject({ sendKey: key, sendAttempt: 2, sendFirstAt: sentAt })
    expect(publicSubmissionPayload(second, { name: 'Dana' })).toEqual({
      name: 'Dana', expected_form_revision: 7, expected_submission_revision: null,
      submission_id: null, submission_hash: null, send_key: key, send_attempt: 2,
    })
  })

  it('starts a new key once the old one is six days old', () => {
    const first = nextSendAttempt(newPublicSubmissionVersion(form), { now: sentAt, newKey: () => key })
    expect(sendKeyUsable(first, sentAt + SEND_KEY_LIFETIME_MS - 1)).toBe(true)
    expect(sendKeyUsable(first, sentAt + SEND_KEY_LIFETIME_MS)).toBe(false)
    const other = '5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b'
    expect(nextSendAttempt(first, { now: sentAt + SEND_KEY_LIFETIME_MS, newKey: () => other }))
      .toMatchObject({ sendKey: other, sendAttempt: 1, sendFirstAt: sentAt + SEND_KEY_LIFETIME_MS })
  })

  it('sends unkeyed where the browser has no crypto, as before keys', () => {
    const fresh = newPublicSubmissionVersion(form)
    expect(nextSendAttempt(fresh, { newKey: () => null })).toBe(fresh)
  })

  it('refuses a malformed key rather than sending it', () => {
    const fresh = newPublicSubmissionVersion(form)
    for (const broken of [
      { sendKey: 'not-a-key', sendAttempt: 1, sendFirstAt: sentAt },
      { sendKey: key, sendAttempt: 0, sendFirstAt: sentAt },
      { sendKey: key, sendAttempt: 10001, sendFirstAt: sentAt },
      { sendKey: key, sendAttempt: 1 },
      { sendAttempt: 1 },
    ]) {
      expect(() => publicSubmissionPayload({ ...fresh, ...broken })).toThrow(SubmissionVersionError)
    }
  })

  it('lets a key go with the send it named, once that send is answered', () => {
    const sent = nextSendAttempt(newPublicSubmissionVersion(form), { now: sentAt, newKey: () => key })
    const matched = confirmPublicSubmission({
      type: 'success', processing_status: 'saved', submission_target: 'matched', form_revision: 7,
      submission_status: 'completed',
    }, sent)
    expect(matched).not.toHaveProperty('sendKey')
    expect(matched).toMatchObject({ submissionHash: null, revision: null })
    const saved = confirmPublicSubmission(publicResult({ submission_status: 'completed', send_kept: true }), sent)
    expect(saved).toMatchObject({ submissionHash: hash, revision: 1 })
    expect(saved).not.toHaveProperty('sendKey')
  })

  it('draws a version-4 key from crypto, also outside a secure context', () => {
    const pattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
    expect(newSendKey()).toMatch(pattern)
    vi.stubGlobal('crypto', { getRandomValues: (bytes: Uint8Array) => bytes.fill(0xff) })
    expect(newSendKey()).toBe('ffffffff-ffff-4fff-bfff-ffffffffffff')
    vi.stubGlobal('crypto', undefined)
    expect(newSendKey()).toBeNull()
  })
})
