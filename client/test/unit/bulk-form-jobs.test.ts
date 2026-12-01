// @vitest-environment jsdom
import { effectScope, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const api = vi.hoisted(() => ({
  bulkReplace: { preview: vi.fn(), start: vi.fn(), status: vi.fn() },
  bulkPdf: { start: vi.fn(), status: vi.fn() },
  bulkNotice: { preview: vi.fn(), start: vi.fn(), status: vi.fn() },
  bulkUndo: { preview: vi.fn(), start: vi.fn(), status: vi.fn() },
}))
vi.mock('~/api/forms', () => ({ formsApi: api }))

import { useBulkNotice, useBulkPdfExport, useBulkTextReplace, useBulkUndo } from '~/composables/query/forms/useBulkFormJobs'

/**
 * Formy — the dashboard side of a workspace-wide bulk form job.
 *
 * Both bulk features run long enough that the browser cannot hold the request
 * open, so the dashboard starts a job and then watches it. What these tests
 * hold is the part that is easy to get wrong and impossible to notice: a run
 * the user has cancelled must never write to state again. A stale poll landing
 * after the dialog closed would reopen it, or worse, report the wrong outcome
 * of the wrong run.
 */

const scopes = []
const locale = ref('en')

function setup(factory) {
  const scope = effectScope()
  scopes.push(scope)

  return { ...scope.run(factory), scope }
}

/** Let the pending promise chain settle without advancing any timers. */
function settle() {
  return Promise.resolve().then().then().then()
}

beforeEach(() => {
  vi.useFakeTimers()
  locale.value = 'en'
  vi.stubGlobal('useI18n', () => ({ locale }))
  Object.values(api).forEach(group => Object.values(group).forEach(fn => fn.mockReset()))
})

afterEach(() => {
  scopes.splice(0).forEach(scope => scope.stop())
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('running a bulk job', () => {
  it('reports progress until the job completes', async () => {
    api.bulkReplace.start.mockResolvedValue({ job_id: 'job-1', total: 3 })
    api.bulkReplace.status
      .mockResolvedValueOnce({ job: { status: 'processing', progress: 30, processed: 1, total: 3 } })
      .mockResolvedValueOnce({ job: { status: 'completed', progress: 100, updated: 3, replacements: 5 } })

    const runner = setup(useBulkTextReplace)
    const run = runner.run(7, { search: 'a', replace: 'b', scope: 'workspace' })

    await settle()
    expect(runner.state.value).toBe('running')
    expect(runner.progress.value).toBe(30)

    await vi.advanceTimersByTimeAsync(2000)
    await run

    expect(runner.state.value).toBe('completed')
    expect(runner.progress.value).toBe(100)
    expect(runner.job.value.updated).toBe(3)
    expect(runner.busy.value).toBe(false)
  })

  it('surfaces a job that failed on the worker', async () => {
    api.bulkReplace.start.mockResolvedValue({ job_id: 'job-1', total: 1 })
    api.bulkReplace.status.mockResolvedValue({
      job: { status: 'failed', error_message: 'ההחלפה נכשלה' },
    })

    const runner = setup(useBulkTextReplace)
    await runner.run(7, { search: 'a', replace: 'b', scope: 'workspace' })

    expect(runner.state.value).toBe('failed')
    expect(runner.error.value).toBe('ההחלפה נכשלה')
  })

  it('surfaces the server message when the job cannot be started', async () => {
    api.bulkReplace.start.mockRejectedValue({ data: { message: 'אין הרשאה' } })

    const runner = setup(useBulkTextReplace)
    await runner.run(7, { search: 'a', replace: 'b', scope: 'workspace' })

    expect(runner.state.value).toBe('failed')
    expect(runner.error.value).toBe('אין הרשאה')
    expect(api.bulkReplace.status).not.toHaveBeenCalled()
  })

  it('fails rather than polling forever when no job id comes back', async () => {
    api.bulkReplace.start.mockResolvedValue({ total: 3 })

    const runner = setup(useBulkTextReplace)
    await runner.run(7, { search: 'a', replace: 'b', scope: 'workspace' })

    expect(runner.state.value).toBe('failed')
    expect(api.bulkReplace.status).not.toHaveBeenCalled()
  })

  describe.each(['start', 'poll', 'worker'])('%s errors', (stage) => {
    it.each([
      { language: 'he', message: 'Server Error', expected: null },
      { language: 'he', message: 'אין הרשאה', expected: 'אין הרשאה' },
      { language: 'en', message: 'Server Error', expected: 'Server Error' },
    ])('uses readable copy for $language: $message', async ({ language, message, expected }) => {
      locale.value = language
      api.bulkReplace.start.mockResolvedValue({ job_id: 'job-1', total: 1 })
      if (stage === 'start') api.bulkReplace.start.mockRejectedValue({ data: { message } })
      if (stage === 'poll') api.bulkReplace.status.mockRejectedValue({ data: { message } })
      if (stage === 'worker') api.bulkReplace.status.mockResolvedValue({ job: { status: 'failed', error_message: message } })

      const runner = setup(useBulkTextReplace)
      await runner.run(7, { search: 'a', replace: 'b', scope: 'workspace' })

      expect(runner.state.value).toBe('failed')
      expect(runner.error.value).toBe(expected)
    })
  })

  it('does not expose a transport exception to the reader', async () => {
    api.bulkReplace.start.mockRejectedValue(new Error('[POST] /bulk: 500 Internal Server Error'))
    const runner = setup(useBulkTextReplace)
    await runner.run(7, {})
    expect(runner.state.value).toBe('failed')
    expect(runner.error.value).toBeNull()
  })
})

describe('cancelling a run', () => {
  it('stops polling and never writes state again', async () => {
    api.bulkReplace.start.mockResolvedValue({ job_id: 'job-1', total: 3 })
    api.bulkReplace.status.mockResolvedValue({
      job: { status: 'processing', progress: 30, processed: 1, total: 3 },
    })

    const runner = setup(useBulkTextReplace)
    runner.run(7, { search: 'a', replace: 'b', scope: 'workspace' })
    await settle()

    const callsAtStop = api.bulkReplace.status.mock.calls.length
    runner.reset()

    expect(runner.state.value).toBe('idle')
    expect(runner.job.value).toBeNull()

    await vi.advanceTimersByTimeAsync(10_000)

    expect(api.bulkReplace.status).toHaveBeenCalledTimes(callsAtStop)
    expect(runner.state.value).toBe('idle')
    expect(runner.job.value).toBeNull()
  })

  it('does not report a cancelled request as a failure', async () => {
    api.bulkReplace.start.mockRejectedValue(Object.assign(new Error('aborted'), { name: 'AbortError' }))

    const runner = setup(useBulkTextReplace)
    await runner.run(7, { search: 'a', replace: 'b', scope: 'workspace' })

    expect(runner.state.value).toBe('starting')
    expect(runner.error.value).toBeNull()
  })

  it('lets a late response from an abandoned run land without disturbing the new one', async () => {
    let resolveFirst
    api.bulkReplace.start
      .mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve }))
      .mockResolvedValueOnce({ job_id: 'job-2', total: 1 })
    api.bulkReplace.status.mockResolvedValue({ job: { status: 'completed', progress: 100, updated: 1 } })

    const runner = setup(useBulkTextReplace)
    runner.run(7, { search: 'a', replace: 'b', scope: 'workspace' })

    const second = runner.run(7, { search: 'c', replace: 'd', scope: 'workspace' })
    resolveFirst({ job_id: 'job-1', total: 99 })

    await second
    await settle()

    expect(runner.state.value).toBe('completed')
    expect(runner.job.value.updated).toBe(1)
    expect(api.bulkReplace.status).toHaveBeenCalledWith(7, 'job-2', expect.anything())
    expect(api.bulkReplace.status).not.toHaveBeenCalledWith(7, 'job-1', expect.anything())
  })
})

describe('each job stays on its own endpoints', () => {
  it('keeps preview out of the job runner, so nothing is queued to look', async () => {
    api.bulkReplace.preview.mockResolvedValue({ matched_forms: 4, total_matches: 9 })

    const runner = setup(useBulkTextReplace)
    const result = await runner.preview(7, { search: 'a', scope: 'workspace' })

    expect(result.matched_forms).toBe(4)
    expect(runner.state.value).toBe('idle')
    expect(api.bulkReplace.start).not.toHaveBeenCalled()
  })

  it('runs the pdf export against the pdf endpoints', async () => {
    api.bulkPdf.start.mockResolvedValue({ job_id: 'job-9', total: 2 })
    api.bulkPdf.status.mockResolvedValue({
      job: { status: 'completed', progress: 100, file_url: 'https://formy.co.il/zip' },
    })

    const runner = setup(useBulkPdfExport)
    await runner.run(7, { scope: 'workspace' })

    expect(runner.state.value).toBe('completed')
    expect(runner.job.value.file_url).toBe('https://formy.co.il/zip')
    expect(api.bulkReplace.start).not.toHaveBeenCalled()
  })

  it('runs the notice against the notice endpoints', async () => {
    api.bulkNotice.start.mockResolvedValue({ job_id: 'job-11', total: 4 })
    api.bulkNotice.status.mockResolvedValue({
      job: { status: 'completed', progress: 100, updated: 4, skipped: 0 },
    })

    const runner = setup(useBulkNotice)
    await runner.run(7, { content: '<p>hi</p>', position: 'end', scope: 'workspace' })

    expect(runner.state.value).toBe('completed')
    expect(runner.job.value.updated).toBe(4)
    expect(api.bulkReplace.start).not.toHaveBeenCalled()
    expect(api.bulkPdf.start).not.toHaveBeenCalled()
  })

  it('previews the notice without queueing anything', async () => {
    api.bulkNotice.preview.mockResolvedValue({ total_forms: 6, will_change: 5, already_present: 1 })

    const runner = setup(useBulkNotice)
    const result = await runner.preview(7, { content: '<p>hi</p>', position: 'end', scope: 'workspace' })

    expect(result.will_change).toBe(5)
    expect(runner.state.value).toBe('idle')
    expect(api.bulkNotice.start).not.toHaveBeenCalled()
  })
})

describe('undoing a bulk run', () => {
  it('reverses the run it is given and reports what came back', async () => {
    api.bulkUndo.start.mockResolvedValue({ job_id: 'undo-1', total: 2 })
    api.bulkUndo.status.mockResolvedValue({ job: { status: 'completed', progress: 100, restored: 2, missing: 0 } })

    const runner = setup(useBulkUndo)
    const run = runner.run(7, { batch_id: 'batch-1' })

    await settle()
    await vi.advanceTimersByTimeAsync(2000)
    await run

    expect(api.bulkUndo.start).toHaveBeenCalledWith(7, { batch_id: 'batch-1' })
    expect(runner.state.value).toBe('completed')
    expect(runner.job.value.restored).toBe(2)
  })

  it('surfaces a run that could not be reversed', async () => {
    api.bulkUndo.start.mockResolvedValue({ job_id: 'undo-1', total: 1 })
    api.bulkUndo.status.mockResolvedValue({ job: { status: 'failed', error_message: 'gone' } })

    const runner = setup(useBulkUndo)
    const run = runner.run(7, { batch_id: 'batch-1' })

    await settle()
    await vi.advanceTimersByTimeAsync(2000)
    await run

    expect(runner.state.value).toBe('failed')
  })
})
