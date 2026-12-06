import { beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() }))
vi.mock('~/api/base', () => ({ apiService: api }))
import { signingApi } from '../../api/signing'
import { formsApi } from '../../api/forms'
import { evidenceApi } from '../../api/evidence'
import { uploadsApi } from '../../api/uploads'
import { formPathSegment, rejectingThrows } from '../../lib/forms/form-path-segment.js'
import { isParticipantToken, PARTICIPANT_TOKEN_MAX_LENGTH } from '../../lib/signing/participant-token.js'

const requested = () => Object.values(api).flatMap(method => method.mock.calls.map(([url]) => url)).sort()
beforeEach(() => Object.values(api).forEach(method => method.mockReset()))

describe('a signing link token in an API path', () => {
  it('is the shape ParticipantTokenSigner mints: two unpadded base64url parts', () => {
    for (const value of ['eyJwaWQiOjF9.c2lnbmF0dXJl', 'a.b', 'A-_z.0-_9', `${'a'.repeat(PARTICIPANT_TOKEN_MAX_LENGTH - 2)}.b`]) {
      expect(isParticipantToken(value)).toBe(true)
    }
    for (const value of ['', '.', 'a.', '.b', 'a.b.c', 'ab', 'a/b.c', 'a.b/..', '../a.b', 'a.b?x', 'a.b#x', 'a.b=', 'a%2Fb.c', 'a.b\n', ' a.b', `${'a'.repeat(PARTICIPANT_TOKEN_MAX_LENGTH)}.b`, null, undefined, 1, ['a.b']]) {
      expect(isParticipantToken(value)).toBe(false)
    }
  })

  it('goes out as it came, and anything else is refused before a request', async () => {
    signingApi.show('eyJwaWQiOjF9.c2ln')
    signingApi.submit('eyJwaWQiOjF9.c2ln', {})
    signingApi.requestCode('eyJwaWQiOjF9.c2ln')
    signingApi.confirmCode('eyJwaWQiOjF9.c2ln', '123456')
    expect(requested()).toEqual([
      '/signing/eyJwaWQiOjF9.c2ln',
      '/signing/eyJwaWQiOjF9.c2ln/submit',
      '/signing/eyJwaWQiOjF9.c2ln/verify/confirm',
      '/signing/eyJwaWQiOjF9.c2ln/verify/request',
    ])
    api.get.mockReset()
    api.post.mockReset()
    for (const token of ['x/../../moderator/impersonate/1', 'a.b?x=1', 'a.b.c', undefined]) {
      await expect(signingApi.show(token)).rejects.toThrow(TypeError)
      await expect(signingApi.submit(token, {})).rejects.toThrow(TypeError)
      await expect(signingApi.requestCode(token)).rejects.toThrow(TypeError)
      await expect(signingApi.confirmCode(token, '1')).rejects.toThrow(TypeError)
    }
    expect(requested()).toEqual([])
  })

  it('keeps the owner\'s flow calls inside their segments', async () => {
    signingApi.flow.reassign('contact-form', 81, 7, {})
    signingApi.steps.get(81)
    expect(requested()).toEqual(['/open/forms/81/signing-steps', '/open/forms/contact-form/signing-flow/81/participants/7/reassign'])
    await expect(signingApi.flow.remind('../x', 1, {})).rejects.toThrow(TypeError)
    await expect(signingApi.flow.archive(81, 'a/b')).rejects.toThrow(TypeError)
  })
})

/**
 * A field id is the form's own data, and a workspace member with edit rights
 * writes it. Used as written, "../x" or "x?y" would re-target another
 * member's request.
 */
describe('a field, integration or sheet id in a form API path', () => {
  it('stays inside its segment', async () => {
    formsApi.integrations.submissionCopy.get(81, 'a?b#c')
    formsApi.integrations.submissionCopy.update(81, 'f%2e', {})
    formsApi.summaryFieldValues(5, 81, 'x\\y')
    formsApi.integrations.googleSheets.sheets(81, 'sheet?id', 3)
    expect(requested()).toEqual([
      '/open/forms/81/email-fields/a%3Fb%23c/submission-copy',
      '/open/forms/81/email-fields/f%252e/submission-copy',
      '/open/forms/81/integrations/google-sheets/destinations/sheet%3Fid/sheets',
      '/open/workspaces/5/form-summary/81/fields/x%5Cy/values',
    ])
    for (const call of [
      () => formsApi.integrations.submissionCopy.get(81, '../../x'),
      () => formsApi.integrations.submissionCopy.update(81, 'a/b', {}),
      () => formsApi.summaryFieldBreakdown(5, 81, '..'),
      () => formsApi.integrations.update(81, '1/../2', {}),
      () => formsApi.integrations.googleSheets.columnAction(81, 2, '../delete', {}),
      () => formsApi.integrations.googleSheets.sheets(81, 'a/b', 3),
      () => formsApi.restoreVersion(5, 81, '../9', 1),
      () => formsApi.pdfTemplates.delete(5, 81, '../1', 1),
      () => formsApi.stats(5, 'x/y'),
    ]) await expect(call()).rejects.toThrow(TypeError)
  })

  it('encodes the other form APIs\' form and response segments too', async () => {
    evidenceApi.submission.get('contact-form', '0f8fad5b-d9cb-469f-a165-70867728950e')
    uploadsApi.uploadFormFile('contact-form', {}, {}, 12)
    expect(requested()).toEqual([
      '/open/forms/contact-form/submissions/0f8fad5b-d9cb-469f-a165-70867728950e/evidence',
      '/open/forms/contact-form/submissions/12/upload-file',
    ])
    await expect(evidenceApi.submission.cancel(81, '../x')).rejects.toThrow(TypeError)
    await expect(uploadsApi.uploadFormFile('x/y', {})).rejects.toThrow(TypeError)
  })
})

describe('the path segment helpers', () => {
  it('refuse a lone surrogate the way they refuse any other value', async () => {
    expect(() => formPathSegment('a\uD800')).toThrow(TypeError)
    await expect(formsApi.publicGet('a\uDC00')).rejects.toThrow(TypeError)
    expect(formPathSegment('טופס-א')).toBe(encodeURIComponent('טופס-א'))
  })

  it('leave an API object\'s other values as they are', () => {
    const marker = new Date(0)
    const wrapped = rejectingThrows({ name: 'x', list: [1], when: marker, nested: { call: () => 1 } })
    expect(wrapped.name).toBe('x')
    expect(wrapped.list).toEqual([1])
    expect(wrapped.when).toBe(marker)
    expect(wrapped.nested.call()).toBe(1)
  })
})
