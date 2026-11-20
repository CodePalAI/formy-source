import { beforeEach, describe, expect, it, vi } from 'vitest'

const apiService = vi.hoisted(() => ({
  get: vi.fn(() => Promise.resolve({})),
  post: vi.fn(() => Promise.resolve({})),
  patch: vi.fn(() => Promise.resolve({})),
  delete: vi.fn(() => Promise.resolve({})),
}))

vi.mock('~/api/base', () => ({ apiService }))

const { compactQuery, GENERATE_TURN_TIMEOUT_MS, studioApi } = await import('~/api/studio')
const { studioMockEnabled } = await import('~/lib/studio/mock/switch')

/**
 * The client half of the studio contract: every call goes to the documented
 * path with the documented body. The API is built in parallel, so this is
 * where a drifted path shows up first.
 */
describe('studio API client', () => {
  beforeEach(() => {
    Object.values(apiService).forEach(fn => fn.mockClear())
  })

  it('asks for access per workspace', () => {
    studioApi.access(12)
    expect(apiService.get).toHaveBeenCalledWith('/studio/12/access', expect.any(Object))
  })

  it('wakes the engine once per ask, leaving the asking again to its poller', () => {
    const controller = new AbortController()
    studioApi.wake(12, { signal: controller.signal })
    expect(apiService.post).toHaveBeenCalledWith('/studio/12/wake', null, expect.objectContaining({
      retry: 0,
      signal: controller.signal,
    }))
  })

  it('lists documents with only the filters that were chosen', () => {
    studioApi.documents.list(12, { search: 'דמי לידה', format: null, health: 'old_name', page: 2, folder: '' })
    expect(apiService.get).toHaveBeenCalledWith('/studio/12/documents', expect.objectContaining({
      query: { search: 'דמי לידה', health: 'old_name', page: 2 },
    }))
  })

  it('uploads a batch as files[] with a matching paths[] entry per file', () => {
    const one = new Blob(['a'], { type: 'application/pdf' })
    const two = new Blob(['b'], { type: 'application/pdf' })
    studioApi.documents.upload(12, [{ file: one, path: 'ארכיון/אבטלה' }, { file: two, path: '' }])

    const [path, body] = apiService.post.mock.calls[0] as unknown as [string, FormData]
    expect(path).toBe('/studio/12/documents')
    expect(body.getAll('files[]')).toHaveLength(2)
    expect(body.getAll('paths[]')).toEqual(['ארכיון/אבטלה', ''])
  })

  it('sends a chat message with its conversation and scope, and reads the history', () => {
    studioApi.chat.send(12, { message: 'אילו טפסים מזכירים פקס?', conversation_id: 'c1', scope: { document_ids: ['a'] } })
    studioApi.chat.list(12, { page: 2 })
    studioApi.chat.get(12, 'c1')

    expect(apiService.post).toHaveBeenCalledWith('/studio/12/chat', { message: 'אילו טפסים מזכירים פקס?', conversation_id: 'c1', scope: { document_ids: ['a'] } }, expect.any(Object))
    expect(apiService.get).toHaveBeenCalledWith('/studio/12/chat', expect.objectContaining({ query: { page: 2 } }))
    expect(apiService.get).toHaveBeenCalledWith('/studio/12/chat/c1', expect.any(Object))
  })

  it('lists, pins and removes library checks', () => {
    studioApi.checks.list(12)
    studioApi.checks.create(12, { message_id: 'm1' })
    studioApi.checks.remove(12, 'k1')

    expect(apiService.get).toHaveBeenCalledWith('/studio/12/checks', expect.any(Object))
    expect(apiService.post).toHaveBeenCalledWith('/studio/12/checks', { message_id: 'm1' }, expect.any(Object))
    expect(apiService.delete).toHaveBeenCalledWith('/studio/12/checks/k1', expect.any(Object))
  })

  it('creates a run from an instruction and a scope', () => {
    studioApi.runs.create(12, { instruction: 'שנו את שם הארגון', document_ids: ['a', 'b'] })
    expect(apiService.post).toHaveBeenCalledWith('/studio/12/runs', { instruction: 'שנו את שם הארגון', document_ids: ['a', 'b'] }, expect.any(Object))
  })

  it('sends plan edits, previews and starts to the run’s own routes', () => {
    studioApi.runs.updatePlan(12, 'r1', { rules: [{ id: 'x', enabled: false }] })
    studioApi.runs.preview(12, 'r1')
    studioApi.runs.start(12, 'r1', { notifyEmail: true, answers: { legal_contexts: 'review' }, planHash: 'h1' })
    studioApi.runs.cancel(12, 'r1')
    studioApi.runs.retryFailed(12, 'r1')

    expect(apiService.patch).toHaveBeenCalledWith('/studio/12/runs/r1/plan', { rules: [{ id: 'x', enabled: false }] }, expect.any(Object))
    expect(apiService.post).toHaveBeenCalledWith('/studio/12/runs/r1/preview', {}, expect.any(Object))
    expect(apiService.post).toHaveBeenCalledWith('/studio/12/runs/r1/start', {
      notify_email: true,
      answers: { legal_contexts: 'review' },
      plan_hash: 'h1',
    }, expect.any(Object))
    expect(apiService.post).toHaveBeenCalledWith('/studio/12/runs/r1/cancel', null, expect.any(Object))
    expect(apiService.post).toHaveBeenCalledWith('/studio/12/runs/r1/retry-failed', null, expect.any(Object))
  })

  it('reviews results per item, all green at once, or undoes the run', () => {
    studioApi.runs.approveItem(12, 'r1', 'i1')
    studioApi.runs.rejectItem(12, 'r1', 'i2')
    studioApi.runs.approveGreen(12, 'r1')
    studioApi.runs.rollback(12, 'r1')

    const paths = apiService.post.mock.calls.map(call => call[0])
    expect(paths).toEqual([
      '/studio/12/runs/r1/items/i1/approve',
      '/studio/12/runs/r1/items/i2/reject',
      '/studio/12/runs/r1/approve-green',
      '/studio/12/runs/r1/rollback',
    ])
  })

  it('asks for a download link as JSON and rolls a document back by version', () => {
    studioApi.documents.download(12, 'd1', 'v3')
    studioApi.documents.rollback(12, 'd1', 'v1')

    expect(apiService.get).toHaveBeenCalledWith('/studio/12/documents/d1/versions/v3/download', expect.objectContaining({
      headers: { Accept: 'application/json' },
    }))
    expect(apiService.post).toHaveBeenCalledWith('/studio/12/documents/d1/rollback', { version_id: 'v1' }, expect.any(Object))
  })

  it('builds exports and new forms through their own routes', () => {
    studioApi.exports.create(12, { include: 'original', formats: ['pdf'] })
    studioApi.exports.get(12, 'e1')
    studioApi.generate.turn(12, { template_id: 't1', messages: [] })
    studioApi.generate.save(12, 'g1')
    studioApi.generate.show(12, 'g1')
    studioApi.generate.render(12, 'g1', { base_revision: 2 })

    expect(apiService.post).toHaveBeenCalledWith('/studio/12/exports', { include: 'original', formats: ['pdf'] }, expect.any(Object))
    expect(apiService.get).toHaveBeenCalledWith('/studio/12/exports/e1', expect.any(Object))
    expect(apiService.post).toHaveBeenCalledWith('/studio/12/generate', { template_id: 't1', messages: [] }, expect.any(Object))
    // A turn is never retried on its own: a second try is the person's choice.
    expect(apiService.post).toHaveBeenCalledWith('/studio/12/generate', expect.anything(), expect.objectContaining({ retry: 0, signal: expect.any(AbortSignal) }))
    expect(apiService.post).toHaveBeenCalledWith('/studio/12/generated/g1/save', null, expect.any(Object))
    expect(apiService.get).toHaveBeenCalledWith('/studio/12/generated/g1', expect.any(Object))
    // A layout tried again is never retried on its own either, and gives up like a turn.
    expect(apiService.post).toHaveBeenCalledWith('/studio/12/generated/g1/render', { base_revision: 2 }, expect.objectContaining({ retry: 0, signal: expect.any(AbortSignal) }))
  })

  it('gives a new-form turn up after 90 seconds, even when it can be cancelled', () => {
    vi.useFakeTimers()
    try {
      apiService.post.mockImplementation(() => new Promise(() => {}))
      const cancel = new AbortController()
      studioApi.generate.turn(12, { template_id: 't1', messages: [] }, { signal: cancel.signal })
      const sent = apiService.post.mock.calls.at(-1)[2].signal
      vi.advanceTimersByTime(GENERATE_TURN_TIMEOUT_MS - 1)
      expect(sent.aborted).toBe(false)
      vi.advanceTimersByTime(1)
      expect(sent.aborted).toBe(true)
      // A time-out is not the person's cancel: the page tells the two apart.
      expect(cancel.signal.aborted).toBe(false)
    }
    finally {
      apiService.post.mockImplementation(() => Promise.resolve({}))
      vi.useRealTimers()
    }
  })

  it('cancels a new-form turn when the person stops it, already stopped or later', () => {
    apiService.post.mockImplementation(() => new Promise(() => {}))
    try {
      const later = new AbortController()
      studioApi.generate.turn(12, { template_id: 't1', messages: [] }, { signal: later.signal })
      const sent = apiService.post.mock.calls.at(-1)[2].signal
      expect(sent.aborted).toBe(false)
      later.abort()
      expect(sent.aborted).toBe(true)

      const before = new AbortController()
      before.abort()
      studioApi.generate.turn(12, { template_id: 't1', messages: [] }, { signal: before.signal })
      expect(apiService.post.mock.calls.at(-1)[2].signal.aborted).toBe(true)
    }
    finally {
      apiService.post.mockImplementation(() => Promise.resolve({}))
    }
  })

  it('never uses the stand-in API outside development', () => {
    expect(studioMockEnabled()).toBe(false)
  })

  it('drops empty values from a query', () => {
    expect(compactQuery({ a: 0, b: '', c: null, d: undefined, e: 'x' })).toEqual({ a: 0, e: 'x' })
  })
})
