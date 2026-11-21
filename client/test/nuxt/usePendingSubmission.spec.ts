import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { ref, computed, nextTick } from 'vue'
import { usePendingSubmission } from '../../lib/forms/composables/usePendingSubmission.js'
import { submissionFailureKind } from '../../lib/forms/submission-revision.js'

vi.mock('@vueuse/core', async () => {
  const { watch } = await import('vue')

  return {
    watchThrottled: (source, callback, options = {}) => {
      return watch(source, (value, oldValue, onCleanup) => {
        callback(value, oldValue, onCleanup)
      }, options)
    }
  }
})

describe('usePendingSubmission', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    window.localStorage.clear()
    window.history.replaceState({}, '', '/forms/test')
  })

  afterEach(() => {
    vi.useRealTimers()
    window.localStorage.clear()
    vi.restoreAllMocks()
  })

  function createPendingSubmission(configOverrides = {}, initialFormData = {}) {
    const formConfig = ref({
      id: 42,
      definition_revision: 1,
      form_pending_submission_key: 'pending-submission-test',
      auto_save: false,
      enable_partial_submissions: false,
      ...configOverrides
    })
    const formData = ref(initialFormData)
    const pendingSubmission = usePendingSubmission(formConfig, computed(() => formData.value))

    return {
      formConfig,
      formData,
      pendingSubmission
    }
  }

  async function flushAutosave() {
    await nextTick()
    await nextTick()
  }

  it('stores submission hash when only partial submissions are enabled', () => {
    const { pendingSubmission } = createPendingSubmission({
      auto_save: false,
      enable_partial_submissions: true
    })

    pendingSubmission.setSubmissionHash('submission-hash-1')

    expect(pendingSubmission.getSubmissionHash()).toBe('submission-hash-1')
    expect(pendingSubmission.get()).toEqual({
      submission_hash: 'submission-hash-1'
    })
  })

  it('preserves submission hash when autosave updates the stored draft', async () => {
    const { formData, pendingSubmission } = createPendingSubmission({
      auto_save: true,
      enable_partial_submissions: true
    }, {
      name: 'Initial value'
    })

    pendingSubmission.setSubmissionHash('submission-hash-2')
    formData.value = {
      name: 'Updated value'
    }

    await flushAutosave()

    expect(pendingSubmission.get()).toEqual({
      name: 'Updated value',
      submission_hash: 'submission-hash-2'
    })
    expect(pendingSubmission.getSubmissionHash()).toBe('submission-hash-2')
  })

  it('does not persist an inactive item answer while retaining it in the current filling session', async () => {
    const properties = [{
      id: 'items', type: 'repeater',
      repeater: { fields: [
        { id: 'include', type: 'checkbox' },
        {
          id: 'details', type: 'text',
          show_when: {
            version: 1,
            conditions: { operatorIdentifier: 'and', children: [{
              identifier: 'include',
              value: {
                operator: 'is_checked', value: true,
                property_meta: { id: 'include', type: 'checkbox', scope: 'item', repeater_id: 'items' },
              },
            }] },
          },
        },
      ] },
    }]
    const { formData, pendingSubmission } = createPendingSubmission({ auto_save: true, properties })
    const answers = { items: [{ include: false, details: 'temporary' }] }
    formData.value = answers
    await flushAutosave()

    expect(pendingSubmission.get()).toEqual({ items: [{ include: false }] })
    expect(answers.items[0].details).toBe('temporary')
    formData.value = { items: [{ include: true, details: answers.items[0].details }] }
    await flushAutosave()
    // A changed answer also records when the draft on this device was saved.
    expect(pendingSubmission.get()).toEqual({ items: [{ include: true, details: 'temporary' }], draft_saved_at: expect.any(Number) })
  })

  it('starts empty instead of restoring answers that carry no draft bookkeeping', () => {
    const { pendingSubmission } = createPendingSubmission({ auto_save: true })
    const key = pendingSubmission.formPendingSubmissionKey.value
    window.localStorage.setItem(key, JSON.stringify({ name: 'Sent already' }))
    window.localStorage.setItem(`${key}-timer`, '1700000000000')
    pendingSubmission.beginVersion()
    pendingSubmission.finishRestore()
    expect(pendingSubmission.versionIssue.value).toBeNull()
    expect(pendingSubmission.getAnswers()).toEqual({})
    expect(window.localStorage.getItem(`${key}-timer`)).toBeNull()
    expect(pendingSubmission.getSubmissionVersion()).toMatchObject({ formId: 42, submissionHash: null, revision: null })
    expect(() => pendingSubmission.markSubmissionAttempt()).not.toThrow()
  })

  it('does not write the answers just sent back once the draft is cleared', async () => {
    const { pendingSubmission, formData } = createPendingSubmission({ auto_save: true })
    pendingSubmission.beginVersion()
    pendingSubmission.finishRestore()
    formData.value = { name: 'Dana' }
    await flushAutosave()
    expect(pendingSubmission.getAnswers()).toEqual({ name: 'Dana' })

    expect(pendingSubmission.clear()).toBe(true)
    // The autosave the throttle scheduled from the last keystrokes.
    formData.value = { name: 'Dana', phone: '0501234567' }
    await flushAutosave()
    expect(window.localStorage.getItem(pendingSubmission.formPendingSubmissionKey.value)).toBeNull()

    pendingSubmission.beginVersion({ skipPendingSubmission: true })
    pendingSubmission.finishRestore()
    formData.value = { name: 'Next respondent' }
    await flushAutosave()
    expect(pendingSubmission.getAnswers()).toEqual({ name: 'Next respondent' })
  })

  it('repeats a send that may have landed under its key, even where it cannot be written down', () => {
    const { pendingSubmission } = createPendingSubmission({ auto_save: true })
    pendingSubmission.beginVersion()
    pendingSubmission.finishRestore()
    const setItem = window.localStorage.setItem.bind(window.localStorage)
    vi.spyOn(window.localStorage, 'setItem').mockImplementation((key, value) => {
      if (String(key).startsWith(pendingSubmission.formPendingSubmissionKey.value)) {
        throw new Error('Quota exhausted')
      }
      setItem(key, value)
    })
    const first = pendingSubmission.markSubmissionAttempt({ allowFreshStorageFallback: true })
    expect(pendingSubmission.versionIssue.value).toBe('storage')

    pendingSubmission.recordSubmissionFailure(new TypeError('Failed to fetch'))
    expect(pendingSubmission.responseIssue.value).toBe('unconfirmed')
    expect(pendingSubmission.retriesBySendKey.value).toBe(true)
    const repeat = pendingSubmission.markSubmissionAttempt({ allowFreshStorageFallback: true })
    expect(repeat).toMatchObject({ submissionHash: null, sendKey: first.sendKey, sendAttempt: 2 })

    // A refused repeat says nothing about the try before it.
    pendingSubmission.recordSubmissionFailure(Object.assign(new Error('Unprocessable'), { status: 422 }))
    expect(pendingSubmission.responseIssue.value).toBe('unconfirmed')
    expect(pendingSubmission.markSubmissionAttempt({ allowFreshStorageFallback: true }).sendKey).toBe(first.sendKey)
  })

  it.each([
    ['a lost connection', new TypeError('Failed to fetch'), 'unconfirmed'],
    ['a server error', Object.assign(new Error('Server Error'), { status: 500 }), 'unconfirmed'],
    ['signing evidence that is briefly unavailable', Object.assign(new Error('Unavailable'), { status: 503, data: { code: 'evidence_unavailable' } }), 'rejected'],
    ['no API task serving behind the load balancer', Object.assign(new Error('Service Unavailable'), { statusCode: 503, data: '<html>503 Service Temporarily Unavailable</html>' }), 'rejected'],
    ['a gateway that lost the API mid-request', Object.assign(new Error('Bad Gateway'), { status: 502 }), 'unconfirmed'],
    ['a gateway that stopped waiting for the API', Object.assign(new Error('Gateway Timeout'), { status: 504 }), 'unconfirmed'],
  ])('classifies %s', (_label, error, kind) => {
    expect(submissionFailureKind(error)).toBe(kind)
  })

  it('lets a new response be sent again after a 503, which nothing stored', () => {
    const { pendingSubmission } = createPendingSubmission({ auto_save: true })
    pendingSubmission.beginVersion()
    pendingSubmission.finishRestore()

    pendingSubmission.markSubmissionAttempt()
    pendingSubmission.recordSubmissionFailure(Object.assign(new Error('Service Unavailable'), { status: 503 }))

    expect(pendingSubmission.responseIssue.value).toBeNull()
    expect(pendingSubmission.get().submission_sync_state).toBe('confirmed')
    expect(() => pendingSubmission.markSubmissionAttempt()).not.toThrow()
  })

  it('repeats a send after a 502, which may have landed, under the same key', () => {
    const { pendingSubmission } = createPendingSubmission({ auto_save: true })
    pendingSubmission.beginVersion()
    pendingSubmission.finishRestore()

    const first = pendingSubmission.markSubmissionAttempt()
    expect(first).toMatchObject({ sendAttempt: 1 })
    expect(first.sendKey).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    pendingSubmission.recordSubmissionFailure(Object.assign(new Error('Bad Gateway'), { status: 502 }))

    expect(pendingSubmission.responseIssue.value).toBe('unconfirmed')
    expect(pendingSubmission.retriesBySendKey.value).toBe(true)
    expect(pendingSubmission.markSubmissionAttempt()).toMatchObject({ sendKey: first.sendKey, sendAttempt: 2 })
    expect(pendingSubmission.get()).toMatchObject({
      submission_sync_state: 'pending',
      submission_version: { sendKey: first.sendKey, sendAttempt: 2 },
    })
  })

  it('sends under a new key once a send is answered', () => {
    const { pendingSubmission } = createPendingSubmission({ auto_save: true, enable_partial_submissions: true })
    pendingSubmission.beginVersion()
    pendingSubmission.finishRestore()
    const first = pendingSubmission.markSubmissionAttempt()
    const submissionHash = '4859e121-1b52-46fb-a4db-41a979b29d74'
    pendingSubmission.setSubmissionVersion({
      formId: 42, formRevision: 1, submissionHash, revision: 1, etag: `"response-${submissionHash}-v1"`,
    })

    const next = pendingSubmission.markSubmissionAttempt()
    expect(next).toMatchObject({ submissionHash, sendAttempt: 1 })
    expect(next.sendKey).not.toBe(first.sendKey)
  })

  it('stops repeating a send under a key six days old, and asks instead', () => {
    const { pendingSubmission } = createPendingSubmission({ auto_save: true })
    pendingSubmission.beginVersion()
    pendingSubmission.finishRestore()
    const first = pendingSubmission.markSubmissionAttempt()
    pendingSubmission.recordSubmissionFailure(new TypeError('Failed to fetch'))
    vi.advanceTimersByTime(6 * 24 * 60 * 60 * 1000)

    pendingSubmission.beginVersion()
    expect(pendingSubmission.responseIssue.value).toBe('unconfirmed')
    expect(pendingSubmission.retriesBySendKey.value).toBe(false)
    expect(() => pendingSubmission.getSubmissionVersion())
      .toThrow(expect.objectContaining({ code: 'submission_save_unconfirmed' }))
    pendingSubmission.reviewAsNewResponse()
    const next = pendingSubmission.markSubmissionAttempt()
    expect(next.sendKey).not.toBe(first.sendKey)
    expect(next.sendAttempt).toBe(1)
  })

  it.each([
    ['a legacy submission hash', { name: 'Keep draft', submission_hash: '8f5c0d2e-7c1a-4c3b-9d6e-2a1b3c4d5e6f' }, {}],
    ['an edit link', { name: 'Keep draft' }, { submissionId: '8f5c0d2e-7c1a-4c3b-9d6e-2a1b3c4d5e6f' }],
  ])('keeps a legacy draft unreviewed when it may belong to %s', (_label, stored, options) => {
    const { pendingSubmission } = createPendingSubmission({ auto_save: true, enable_partial_submissions: true })
    window.localStorage.setItem(pendingSubmission.formPendingSubmissionKey.value, JSON.stringify(stored))
    pendingSubmission.beginVersion(options)
    pendingSubmission.finishRestore()
    expect(pendingSubmission.versionIssue.value).toBe('unreviewed')
    expect(pendingSubmission.getAnswers()).toEqual({ name: 'Keep draft' })
    expect(() => pendingSubmission.getSubmissionVersion()).toThrow()
    expect(pendingSubmission.get()).not.toHaveProperty('submission_version')
  })

  it('never deletes or overwrites an unreadable stored draft', async () => {
    const { pendingSubmission, formData } = createPendingSubmission({ auto_save: true })
    const key = pendingSubmission.formPendingSubmissionKey.value
    window.localStorage.setItem(key, '{not-readable')
    pendingSubmission.beginVersion()
    pendingSubmission.finishRestore()
    formData.value = { name: 'New in-memory answer' }
    await flushAutosave()
    expect(pendingSubmission.versionIssue.value).toBe('unreadable')
    expect(window.localStorage.getItem(key)).toBe('{not-readable')
    expect(() => pendingSubmission.markSubmissionAttempt()).toThrow()
  })

  it('refuses a request when its pending marker cannot be persisted', () => {
    const { pendingSubmission } = createPendingSubmission({ auto_save: true })
    pendingSubmission.beginVersion()
    pendingSubmission.finishRestore()
    const setItem = window.localStorage.setItem.bind(window.localStorage)
    vi.spyOn(window.localStorage, 'setItem').mockImplementation((key, value) => {
      if (String(key).startsWith(pendingSubmission.formPendingSubmissionKey.value)) {
        throw new Error('Quota exhausted')
      }
      setItem(key, value)
    })
    expect(() => pendingSubmission.markSubmissionAttempt()).toThrow()
    expect(pendingSubmission.versionIssue.value).toBe('storage')
  })

  it('allows a fresh final response to use its in-memory version when storage is unavailable', () => {
    const { pendingSubmission } = createPendingSubmission({ auto_save: true })
    pendingSubmission.beginVersion()
    pendingSubmission.finishRestore()
    const setItem = window.localStorage.setItem.bind(window.localStorage)
    vi.spyOn(window.localStorage, 'setItem').mockImplementation((key, value) => {
      if (String(key).startsWith(pendingSubmission.formPendingSubmissionKey.value)) {
        throw new Error('Quota exhausted')
      }
      setItem(key, value)
    })

    expect(() => pendingSubmission.markSubmissionAttempt()).toThrow()
    expect(() => pendingSubmission.getSubmissionVersion()).toThrow()
    expect(pendingSubmission.getSubmissionVersion({ allowFreshStorageFallback: true }).submissionHash).toBeNull()
    expect(() => pendingSubmission.markSubmissionAttempt({ allowFreshStorageFallback: true })).not.toThrow()
    expect(pendingSubmission.versionIssue.value).toBe('storage')
  })

  it('does not report successful local cleanup when timer removal fails', () => {
    const { pendingSubmission } = createPendingSubmission({ auto_save: true })
    pendingSubmission.beginVersion()
    pendingSubmission.finishRestore()
    const removeItem = window.localStorage.removeItem.bind(window.localStorage)
    vi.spyOn(window.localStorage, 'removeItem').mockImplementation((key) => {
      if (String(key).endsWith('-timer')) throw new Error('Storage unavailable')
      removeItem(key)
    })
    expect(pendingSubmission.clear()).toBe(false)
    expect(pendingSubmission.versionIssue.value).toBe('storage')
    expect(() => pendingSubmission.getSubmissionVersion()).toThrow()
  })

  it('does not rebase a stored edit onto a newer loaded response', async () => {
    const { pendingSubmission, formData } = createPendingSubmission({ auto_save: true, editable_submissions: true })
    const submissionHash = '4859e121-1b52-46fb-a4db-41a979b29d74'
    const version = { formId: 42, formRevision: 1, submissionHash, revision: 2, etag: `"response-${submissionHash}-v2"` }
    pendingSubmission.beginVersion()
    pendingSubmission.setSubmissionVersion(version)
    pendingSubmission.finishRestore()
    formData.value = { name: 'Local edit' }
    await flushAutosave()
    pendingSubmission.beginVersion()
    const result = pendingSubmission.acceptLoadedVersion({ ...version, revision: 3, etag: `"response-${submissionHash}-v3"` })
    pendingSubmission.finishRestore()
    expect(result).toEqual({ preserveDraft: true, answers: { name: 'Local edit' } })
    expect(pendingSubmission.versionIssue.value).toBe('conflict')
    expect(pendingSubmission.get().submission_version.revision).toBe(2)
  })

  it('reopens a page closed mid-send ready to repeat that send under its key', () => {
    const { pendingSubmission } = createPendingSubmission({ auto_save: true })
    pendingSubmission.beginVersion()
    pendingSubmission.finishRestore()
    const first = pendingSubmission.markSubmissionAttempt()
    pendingSubmission.beginVersion()
    expect(pendingSubmission.versionIssue.value).toBe('unconfirmed')
    expect(pendingSubmission.retriesBySendKey.value).toBe(true)
    expect(pendingSubmission.markSubmissionAttempt()).toMatchObject({ sendKey: first.sendKey, sendAttempt: 2 })
  })

  it('requires explicit review after an uncertain attempt with no key, and clears only its target', () => {
    const { pendingSubmission } = createPendingSubmission({ auto_save: true })
    // Written before send keys: nothing names the send that may have landed.
    window.localStorage.setItem(pendingSubmission.formPendingSubmissionKey.value, JSON.stringify({
      name: 'Sent?', submission_hash: null, submission_sync_state: 'pending',
      submission_version: { formId: 42, formRevision: 1, submissionHash: null, revision: null, etag: null },
    }))
    pendingSubmission.beginVersion()
    expect(pendingSubmission.versionIssue.value).toBe('unconfirmed')
    expect(pendingSubmission.retriesBySendKey.value).toBe(false)
    expect(() => pendingSubmission.getSubmissionVersion()).toThrow()
    pendingSubmission.reviewAsNewResponse()
    expect(pendingSubmission.getSubmissionVersion().submissionHash).toBeNull()
    expect(pendingSubmission.get().submission_sync_state).toBe('confirmed')
  })

  it('cannot write old state into a new URL or form context', async () => {
    const { pendingSubmission, formConfig, formData } = createPendingSubmission({ auto_save: true })
    pendingSubmission.beginVersion()
    pendingSubmission.finishRestore()
    const oldKey = pendingSubmission.formPendingSubmissionKey.value
    const old = window.localStorage.getItem(oldKey)
    window.history.replaceState({}, '', '/forms/different')
    formConfig.value = { ...formConfig.value, id: 84 }
    formData.value = { name: 'Different context' }
    await flushAutosave()
    expect(() => pendingSubmission.getSubmissionVersion()).toThrow()
    expect(window.localStorage.getItem(oldKey)).toBe(old)
    expect(window.localStorage.getItem(pendingSubmission.formPendingSubmissionKey.value)).toBeNull()
  })

  it('keeps the same draft and submit context when only the URL fragment changes', async () => {
    const { pendingSubmission, formData } = createPendingSubmission({ auto_save: true })
    pendingSubmission.beginVersion()
    pendingSubmission.finishRestore()
    const key = pendingSubmission.formPendingSubmissionKey.value
    window.history.replaceState({}, '', '/forms/test#main')
    formData.value = { name: 'After skip link' }
    await flushAutosave()
    expect(pendingSubmission.formPendingSubmissionKey.value).toBe(key)
    expect(pendingSubmission.get()).toMatchObject({ name: 'After skip link' })
    expect(() => pendingSubmission.markSubmissionAttempt()).not.toThrow()
  })

  describe('on a form whose every response is new', () => {
    const freshVersion = { formId: 42, formRevision: 1, submissionHash: null, revision: null, etag: null }
    const conflictError = () => Object.assign(new Error('refused'), { name: 'SubmissionVersionError' })

    it('continues a draft an earlier refusal flagged, instead of stopping every later visit', () => {
      const { pendingSubmission } = createPendingSubmission({ auto_save: true })
      window.localStorage.setItem(pendingSubmission.formPendingSubmissionKey.value, JSON.stringify({
        name: 'Signed agreement', submission_hash: null, submission_version: freshVersion, submission_sync_state: 'conflict',
      }))
      pendingSubmission.beginVersion()
      pendingSubmission.finishRestore()

      expect(pendingSubmission.versionIssue.value).toBeNull()
      expect(pendingSubmission.getAnswers()).toEqual({ name: 'Signed agreement' })
      expect(pendingSubmission.getSubmissionVersion().submissionHash).toBeNull()
      expect(pendingSubmission.get().submission_sync_state).toBe('confirmed')
    })

    it('still asks for review where a response can be edited later', () => {
      const { pendingSubmission } = createPendingSubmission({ auto_save: true, editable_submissions: true })
      window.localStorage.setItem(pendingSubmission.formPendingSubmissionKey.value, JSON.stringify({
        name: 'Signed agreement', submission_hash: null, submission_version: freshVersion, submission_sync_state: 'conflict',
      }))
      pendingSubmission.beginVersion()

      expect(pendingSubmission.versionIssue.value).toBe('conflict')
      expect(() => pendingSubmission.getSubmissionVersion({ allowFreshStorageFallback: true })).toThrow()
    })

    it('sends as a new response when the draft context moved under the page', async () => {
      const { pendingSubmission } = createPendingSubmission({ auto_save: true })
      pendingSubmission.beginVersion()
      pendingSubmission.finishRestore()
      window.history.replaceState({}, '', '/forms/test?utm_source=whatsapp')

      expect(() => pendingSubmission.getSubmissionVersion()).toThrow()
      expect(pendingSubmission.getSubmissionVersion({ allowFreshStorageFallback: true })).toMatchObject(freshVersion)
      expect(() => pendingSubmission.markSubmissionAttempt({ allowFreshStorageFallback: true })).not.toThrow()
      expect(pendingSubmission.get().submission_sync_state).toBe('pending')
    })

    it('repeats, rather than refuses, a send that may have landed', () => {
      const { pendingSubmission } = createPendingSubmission({ auto_save: true })
      pendingSubmission.beginVersion()
      pendingSubmission.finishRestore()
      const first = pendingSubmission.markSubmissionAttempt()
      pendingSubmission.beginVersion()

      expect(pendingSubmission.versionIssue.value).toBe('unconfirmed')
      expect(pendingSubmission.getSubmissionVersion({ allowFreshStorageFallback: true }).sendKey).toBe(first.sendKey)
    })

    it('still refuses a send that may have landed under no key', () => {
      const { pendingSubmission } = createPendingSubmission({ auto_save: true })
      window.localStorage.setItem(pendingSubmission.formPendingSubmissionKey.value, JSON.stringify({
        name: 'Sent?', submission_hash: null, submission_version: freshVersion, submission_sync_state: 'unconfirmed',
      }))
      pendingSubmission.beginVersion()

      expect(pendingSubmission.versionIssue.value).toBe('unconfirmed')
      expect(() => pendingSubmission.getSubmissionVersion({ allowFreshStorageFallback: true })).toThrow()
    })

    it('keeps the key of a lost send when the form changed since, so what landed is updated', () => {
      const { pendingSubmission, formConfig } = createPendingSubmission({ auto_save: true })
      pendingSubmission.beginVersion()
      pendingSubmission.finishRestore()
      const first = pendingSubmission.markSubmissionAttempt()
      pendingSubmission.recordSubmissionFailure(new TypeError('Load failed'))
      // The repeat finds the form changed: refused, and the form reloads.
      pendingSubmission.markSubmissionAttempt()
      pendingSubmission.recordSubmissionFailure(Object.assign(new Error('Precondition Failed'), {
        status: 412, data: { code: 'form_revision_conflict' },
      }))
      formConfig.value = { ...formConfig.value, definition_revision: 2 }
      pendingSubmission.beginVersion()
      pendingSubmission.finishRestore()

      expect(pendingSubmission.markSubmissionAttempt({ allowFreshStorageFallback: true }))
        .toMatchObject({ formRevision: 2, submissionHash: null, sendKey: first.sendKey, sendAttempt: 3 })
    })

    it('sends from memory without touching a draft the browser cannot read', () => {
      const { pendingSubmission } = createPendingSubmission({ auto_save: true })
      const key = pendingSubmission.formPendingSubmissionKey.value
      window.localStorage.setItem(key, '{not-readable')
      pendingSubmission.beginVersion()
      pendingSubmission.finishRestore()

      expect(pendingSubmission.getSubmissionVersion({ allowFreshStorageFallback: true }).submissionHash).toBeNull()
      expect(() => pendingSubmission.markSubmissionAttempt({ allowFreshStorageFallback: true })).not.toThrow()
      expect(pendingSubmission.versionIssue.value).toBe('unreadable')
      expect(window.localStorage.getItem(key)).toBe('{not-readable')
    })

    it('reports what stopped a refused send without any answer', () => {
      const { pendingSubmission } = createPendingSubmission({ auto_save: true, editable_submissions: true })
      pendingSubmission.beginVersion()
      pendingSubmission.finishRestore()
      window.history.replaceState({}, '', '/forms/test?moved=1')

      let refusal: { detail?: Record<string, string> } | undefined
      try { pendingSubmission.getSubmissionVersion({ allowFreshStorageFallback: true }) } catch (error) { refusal = error as typeof refusal }
      expect(refusal?.detail).toEqual({ context: 'moved', version: 'new', issue: 'none' })
    })
  })

  it('does not write down a refusal that never left the browser', () => {
    const { pendingSubmission } = createPendingSubmission({ auto_save: true, editable_submissions: true })
    pendingSubmission.beginVersion()
    pendingSubmission.finishRestore()

    pendingSubmission.recordSubmissionFailure(new (class SubmissionVersionError extends Error {})('refused'), { attempted: false })
    expect(pendingSubmission.get().submission_sync_state).toBe('confirmed')

    pendingSubmission.recordSubmissionFailure(Object.assign(new Error('Conflict'), { status: 409 }))
    expect(pendingSubmission.get().submission_sync_state).toBe('conflict')
  })
})
