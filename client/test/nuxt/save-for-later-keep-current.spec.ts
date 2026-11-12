import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, reactive, ref, shallowRef, type EffectScope } from 'vue'
import { useSaveForLater } from '../../lib/forms/composables/useSaveForLater'

/**
 * Once a "continue later" link is out, it keeps up with the respondent: a
 * new step, a page left in the background and a pause in typing save again,
 * quietly, to the same link, and never send another email. The server side
 * (no mail, and a refusal for a link that is gone) is SaveForLaterTest's.
 */

const mocks = vi.hoisted(() => ({ answer: vi.fn(), revoke: vi.fn() }))
vi.mock('~/api/forms', () => ({
  formsApi: { submissions: { answer: mocks.answer }, resume: { revoke: mocks.revoke } },
}))
// The response versioning has its own spec; here every save lands.
vi.mock('../../lib/forms/submission-revision.js', async importOriginal => ({
  ...(await importOriginal<typeof import('../../lib/forms/submission-revision.js')>()),
  publicSubmissionPayload: (_base: unknown, answers: Record<string, unknown>) => ({ ...answers }),
  confirmPublicSubmission: () => ({}),
  publicSubmissionVersion: () => ({}),
}))

const LINK = { email: 'dana@example.com', mailed: true, sent_at: '2026-11-10T10:00:00Z', expires_at: '2026-12-10T10:00:00Z' }
const scopes: EffectScope[] = []

function setup({ partialSync = false } = {}) {
  const data = ref<Record<string, unknown>>({ name: 'Dana', sig: 'data:image/png;base64,AAAA' })
  const state = reactive({ currentPage: 0, pageHistory: [] as number[], isProcessing: false, isUploading: false, isSubmitted: false })
  const pending = {
    markSubmissionAttempt: vi.fn(() => ({ etag: null })),
    acceptSavedDraft: vi.fn(),
    getSubmissionHash: vi.fn(() => '5f0c1d2e-3a4b-4c5d-8e6f-7a8b9c0d1e2f'),
    recordSubmissionFailure: vi.fn(),
    versionIssue: ref<string | null>(null),
    getOpeningDraft: vi.fn(() => null),
    adoptResumedVersion: vi.fn(),
    rememberDraftTime: vi.fn(),
  }
  const scope = effectScope()
  scopes.push(scope)
  const saveForLater = scope.run(() => useSaveForLater({
    config: ref({ slug: 'intake', properties: [{ id: 'name', type: 'text' }, { id: 'sig', type: 'signature' }] }),
    form: { data: () => data.value },
    state,
    structure: shallowRef({ pageCount: ref(3) }),
    pending,
    partial: { stopSync: vi.fn(async () => {}), startSync: vi.fn() },
    partialSyncEnabled: () => partialSync,
    attribution: ref({}),
    initialization: {
      resetAndFill: (answers: Record<string, unknown>) => { data.value = { ...answers } },
      requireFreshSmsConsent: vi.fn(),
    },
    clampCurrentPage: vi.fn(),
    generation: () => 1,
    isCurrentGeneration: () => true,
  }))!
  return { saveForLater, data, state, pending }
}

const lastPayload = () => mocks.answer.mock.lastCall?.[1]

describe('keeping a sent "continue later" link current', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    mocks.answer.mockReset()
    mocks.revoke.mockReset()
    mocks.answer.mockImplementation(async () => ({ save_for_later: { ...LINK, mailed: true } }))
  })
  afterEach(() => {
    scopes.splice(0).forEach(scope => scope.stop())
    vi.useRealTimers()
  })

  it('saves the next step to the same link, quietly, without asking for mail', async () => {
    const { saveForLater, state } = setup()
    await saveForLater.save({ email: LINK.email })
    expect(lastPayload().save_for_later).toMatchObject({ email: LINK.email, resend: false })
    // The server says a quiet save mailed nothing; the panel still says the link went out.
    mocks.answer.mockImplementation(async () => ({ save_for_later: { ...LINK, mailed: false } }))

    state.pageHistory = [0]
    state.currentPage = 1
    await nextTick()
    await saveForLater.settled()

    expect(mocks.answer).toHaveBeenCalledTimes(2)
    const quiet = lastPayload().save_for_later
    expect(quiet).toMatchObject({ email: LINK.email, page: 1, history: [0], quiet: true })
    expect(quiet).not.toHaveProperty('resend')
    expect(saveForLater.lastSaved.value).toMatchObject({ email: LINK.email, mailed: true })
    expect(saveForLater.saving.value).toBe(false)
  })

  it('never keeps a signature in the draft it sends', async () => {
    const { saveForLater } = setup()
    await saveForLater.save({ email: LINK.email })
    expect(lastPayload()).toMatchObject({ name: 'Dana', sig: null, is_partial: true })
  })

  it('follows a pause in typing, not every key', async () => {
    const { saveForLater, data } = setup()
    await saveForLater.save({ email: LINK.email })
    data.value = { ...data.value, name: 'Dan' }
    await nextTick()
    await vi.advanceTimersByTimeAsync(3000)
    data.value = { ...data.value, name: 'Dana Levi' }
    await nextTick()
    await vi.advanceTimersByTimeAsync(4999)
    expect(mocks.answer).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    await saveForLater.settled()
    expect(mocks.answer).toHaveBeenCalledTimes(2)
    expect(lastPayload()).toMatchObject({ name: 'Dana Levi', save_for_later: { quiet: true } })
  })

  it('leaves typing to the partial-response sync when the form has it, and follows the step', async () => {
    const { saveForLater, data, state } = setup({ partialSync: true })
    await saveForLater.save({ email: LINK.email })
    data.value = { ...data.value, name: 'Dan' }
    await nextTick()
    await vi.advanceTimersByTimeAsync(10000)
    expect(mocks.answer).toHaveBeenCalledTimes(1)
    state.currentPage = 1
    await nextTick()
    await saveForLater.settled()
    expect(mocks.answer).toHaveBeenCalledTimes(2)
  })

  it('saves when the page goes to the background, and only when something moved', async () => {
    const { saveForLater, data } = setup()
    await saveForLater.save({ email: LINK.email })
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
    try {
      document.dispatchEvent(new Event('visibilitychange'))
      await saveForLater.settled()
      expect(mocks.answer).toHaveBeenCalledTimes(1)
      data.value = { ...data.value, name: 'Dan' }
      document.dispatchEvent(new Event('visibilitychange'))
      await saveForLater.settled()
      expect(mocks.answer).toHaveBeenCalledTimes(2)
    } finally {
      delete (document as { visibilityState?: unknown }).visibilityState
    }
  })

  it('says the link fell behind when keeping it current fails, and catches up on the next save', async () => {
    const { saveForLater, state } = setup()
    await saveForLater.save({ email: LINK.email })
    mocks.answer.mockRejectedValueOnce(Object.assign(new Error('offline'), { status: 0 }))
    state.currentPage = 1
    await nextTick()
    await saveForLater.settled()
    expect(saveForLater.behind.value).toBe(true)
    expect(saveForLater.lastSaved.value).not.toBeNull()

    state.currentPage = 2
    await nextTick()
    await saveForLater.settled()
    expect(saveForLater.behind.value).toBe(false)
  })

  it('lets go of a link that was cancelled, replaced or ran out', async () => {
    const { saveForLater, state } = setup()
    await saveForLater.save({ email: LINK.email })
    mocks.answer.mockRejectedValueOnce({ status: 422, data: { code: 'save_for_later_link_gone' } })
    state.currentPage = 1
    await nextTick()
    await saveForLater.settled()
    expect(saveForLater.lastSaved.value).toBeNull()
    expect(saveForLater.behind.value).toBe(false)
    state.currentPage = 2
    await nextTick()
    await saveForLater.settled()
    expect(mocks.answer).toHaveBeenCalledTimes(2)
  })

  it('lets the respondent\'s own save wait for a quiet one on its way', async () => {
    const { saveForLater, state } = setup()
    await saveForLater.save({ email: LINK.email })
    let land!: (value: unknown) => void
    mocks.answer.mockImplementationOnce(() => new Promise((resolve) => { land = resolve }))
    state.currentPage = 1
    await nextTick()
    await vi.waitFor(() => expect(mocks.answer).toHaveBeenCalledTimes(2))
    expect(saveForLater.isSaving()).toBe(true)

    const own = saveForLater.save({ email: 'other@example.com' })
    land({ save_for_later: { ...LINK, mailed: false } })
    await expect(own).resolves.toBeTruthy()
    expect(mocks.answer).toHaveBeenCalledTimes(3)
    expect(lastPayload().save_for_later).toMatchObject({ email: 'other@example.com', resend: false })
  })

  it('stops keeping a link that belongs to another response', async () => {
    const { saveForLater, state, pending } = setup()
    await saveForLater.save({ email: LINK.email })
    pending.getSubmissionHash.mockReturnValue('0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d')
    state.currentPage = 1
    await nextTick()
    await saveForLater.settled()
    expect(mocks.answer).toHaveBeenCalledTimes(1)
    expect(saveForLater.lastSaved.value).toBeNull()
  })

  it('waits for the respondent while a send\'s answer is unknown', async () => {
    const { saveForLater, state, pending } = setup()
    await saveForLater.save({ email: LINK.email })
    pending.versionIssue.value = 'unconfirmed'
    state.currentPage = 1
    await nextTick()
    await saveForLater.settled()
    expect(mocks.answer).toHaveBeenCalledTimes(1)
    expect(saveForLater.behind.value).toBe(true)
  })

  it('keeps the link that opened the page current from there', async () => {
    const { saveForLater, state, data } = setup()
    data.value = {}
    await saveForLater.resume({
      status: 'open', email: LINK.email, data: { name: 'Saved' }, saved_at: '2026-11-10T10:00:00Z',
      expires_at: LINK.expires_at, position: { page: 1, history: [0] },
    })
    await nextTick()
    await saveForLater.settled()
    // Opening the draft is not a change to save.
    expect(mocks.answer).not.toHaveBeenCalled()
    expect(saveForLater.lastSaved.value).toMatchObject({ email: LINK.email, mailed: false, resumed: true })
    expect(state.currentPage).toBe(1)

    state.currentPage = 2
    await nextTick()
    await saveForLater.settled()
    expect(lastPayload()).toMatchObject({ name: 'Saved', save_for_later: { email: LINK.email, page: 2, quiet: true } })
  })

  it('says the link is behind when this device\'s newer answers won', async () => {
    const { saveForLater, pending } = setup()
    pending.getOpeningDraft.mockReturnValue({ answers: { name: 'Newer here' }, savedAt: Date.parse('2026-11-11T10:00:00Z') } as never)
    const choice = await saveForLater.resume({
      status: 'open', email: LINK.email, data: { name: 'Saved' }, saved_at: '2026-11-10T10:00:00Z', expires_at: LINK.expires_at,
    })
    expect(choice.use).toBe('device')
    expect(saveForLater.behind.value).toBe(true)
    expect(mocks.answer).not.toHaveBeenCalled()
  })
})
