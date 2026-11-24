// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h } from 'vue'
import { mount } from '@vue/test-utils'

const { generate, get, usage } = vi.hoisted(() => ({
  generate: vi.fn(),
  get: vi.fn(),
  // A failed generation is refunded server-side, so the composable re-reads
  // the allowance on its way out of the error path.
  usage: vi.fn(() => Promise.resolve({ ai_usage: null })),
}))

vi.mock('~/api/forms', () => ({
  formsApi: {
    ai: { generate, get, usage },
  },
}))

import {
  AI_GENERATION_MAX_ATTEMPTS,
  AI_GENERATION_MAX_CONSECUTIVE_POLL_ERRORS,
  AI_GENERATION_MIN_RESUME_ATTEMPTS,
  AI_GENERATION_POLL_INTERVAL_MS,
  useAiGenerationJob,
} from '~/composables/forms/useAiGenerationJob'

/** What ofetch rejects with when the request never got an answer. */
function networkError() {
  return Object.assign(
    new Error('[GET] "/forms/ai/job-1": <no response> Failed to fetch', { cause: new TypeError('Failed to fetch') }),
    { name: 'FetchError' },
  )
}

/** What ofetch rejects with when the server answered with an error status. */
function httpError(status: number) {
  return Object.assign(new Error(`[GET] "/forms/ai/job-1": ${status}`), { name: 'FetchError', status, statusCode: status })
}

function mountJob() {
  return mount(defineComponent({
    setup() {
      return useAiGenerationJob()
    },
    render: () => h('div'),
  }))
}

beforeEach(() => {
  vi.useFakeTimers()
  generate.mockReset()
  get.mockReset()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('useAiGenerationJob', () => {
  it('rejects an empty prompt without making a request', async () => {
    const wrapper = mountJob()

    await expect(wrapper.vm.start({ prompt: '   ' })).rejects.toThrow('generation_prompt_required')
    expect(generate).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('polls to completion and parses the generated structure', async () => {
    generate.mockResolvedValue({ ai_form_completion_id: 'job-1' })
    get.mockResolvedValue({
      ai_form_completion: {
        status: 'completed',
        result: JSON.stringify({ title: 'Generated', properties: [] }),
      },
    })
    const wrapper = mountJob()

    const resultPromise = wrapper.vm.start({ prompt: 'Contact form', presentationStyle: 'focused' })
    await Promise.resolve()
    await vi.advanceTimersByTimeAsync(AI_GENERATION_POLL_INTERVAL_MS)

    await expect(resultPromise).resolves.toMatchObject({
      structure: { title: 'Generated', properties: [] },
      completionId: 'job-1',
    })
    expect(generate).toHaveBeenCalledWith({
      form_prompt: 'Contact form',
      generation_params: { presentation_style: 'focused' },
    })
    expect(wrapper.vm.status).toBe('completed')
    wrapper.unmount()
  })

  // The worker writes what failed and whether it handed the files back; the
  // screen needs both to say something useful and keep the attachments.
  it('carries the reason and the kept files with a failed generation', async () => {
    generate.mockResolvedValue({ ai_form_completion_id: 'job-1' })
    get.mockResolvedValue({
      ai_form_completion: {
        status: 'failed',
        error: 'AI creation is not available right now.',
        error_code: 'ai_unavailable',
        context: { attachments_returned: true },
      },
    })
    const wrapper = mountJob()

    const outcome = wrapper.vm.start({ prompt: 'Contact form' }).then(() => null, error => error)
    await Promise.resolve()
    await vi.advanceTimersByTimeAsync(AI_GENERATION_POLL_INTERVAL_MS)

    const error = await outcome
    expect(error.message).toBe('generation_failed')
    expect(error.data).toEqual({
      message: 'AI creation is not available right now.',
      code: 'ai_unavailable',
      attachmentsKept: true,
    })
    wrapper.unmount()
  })

  it('treats a failure from before the reason was recorded as a plain failure', async () => {
    generate.mockResolvedValue({ ai_form_completion_id: 'job-1' })
    get.mockResolvedValue({ ai_form_completion: { status: 'failed' } })
    const wrapper = mountJob()

    const outcome = wrapper.vm.start({ prompt: 'Contact form' }).then(() => null, error => error)
    await Promise.resolve()
    await vi.advanceTimersByTimeAsync(AI_GENERATION_POLL_INTERVAL_MS)

    expect((await outcome).data).toEqual({ message: null, code: 'generation_failed', attachmentsKept: false })
    wrapper.unmount()
  })

  it('stays idle when a cancelled start request resolves late', async () => {
    let resolveGenerate
    generate.mockImplementation(() => new Promise((resolve) => {
      resolveGenerate = resolve
    }))
    const wrapper = mountJob()

    const resultPromise = wrapper.vm.start({ prompt: 'Survey' })
    wrapper.vm.cancel()
    resolveGenerate({ ai_form_completion_id: 'late-job' })

    await expect(resultPromise).rejects.toThrow('generation_cancelled')
    expect(wrapper.vm.status).toBe('idle')
    expect(get).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('rides out a transient poll failure instead of losing the form', async () => {
    // A run lasts up to three minutes and polls 45 times. One blip - a dropped
    // connection, a 502 from a redeploy - must not throw away a generation the
    // server is still happily working on.
    generate.mockResolvedValue({ ai_form_completion_id: 'job-1' })
    get
      .mockRejectedValueOnce(new Error('Network request failed'))
      .mockResolvedValue({
        ai_form_completion: {
          status: 'completed',
          result: JSON.stringify({ title: 'Generated', properties: [] }),
        },
      })
    const wrapper = mountJob()

    const resultPromise = wrapper.vm.start({ prompt: 'Contact form' })
    await Promise.resolve()
    await vi.advanceTimersByTimeAsync(AI_GENERATION_POLL_INTERVAL_MS * 2)

    await expect(resultPromise).resolves.toMatchObject({ structure: { title: 'Generated', properties: [] } })
    wrapper.unmount()
  })

  // Production, an Android author: the phone went to another app while the
  // form was being built, three reads failed in twelve seconds, and the
  // composer reported a failure. The form finished, charged, seconds later.
  it.each([
    { label: 'a dropped connection', error: () => networkError() },
    { label: 'a gateway 502 mid-deploy', error: () => httpError(502) },
    { label: 'a 503 while the API restarts', error: () => httpError(503) },
    { label: 'a bare fetch rejection', error: () => new TypeError('Failed to fetch') },
  ])('keeps polling through $label until the generation lands', async ({ error }) => {
    generate.mockResolvedValue({ ai_form_completion_id: 'job-1' })
    const outage = AI_GENERATION_MAX_CONSECUTIVE_POLL_ERRORS * 4
    for (let i = 0; i < outage; i += 1) get.mockRejectedValueOnce(error())
    get.mockResolvedValue({
      ai_form_completion: {
        status: 'completed',
        result: JSON.stringify({ title: 'Generated', properties: [] }),
      },
    })
    const wrapper = mountJob()

    const resultPromise = wrapper.vm.start({ prompt: 'Contact form' })
    await Promise.resolve()
    await vi.advanceTimersByTimeAsync(AI_GENERATION_POLL_INTERVAL_MS * (outage + 1))

    await expect(resultPromise).resolves.toMatchObject({ structure: { title: 'Generated', properties: [] } })
    expect(get).toHaveBeenCalledTimes(outage + 1)
    expect(wrapper.vm.status).toBe('completed')
    wrapper.unmount()
  })

  it('stops at the job deadline when the connection never comes back', async () => {
    generate.mockResolvedValue({ ai_form_completion_id: 'job-1' })
    get.mockImplementation(() => Promise.reject(networkError()))
    const wrapper = mountJob()

    const resultPromise = wrapper.vm.start({ prompt: 'Contact form' })
    const assertion = expect(resultPromise).rejects.toThrow('generation_timeout')
    await Promise.resolve()
    await vi.advanceTimersByTimeAsync(AI_GENERATION_POLL_INTERVAL_MS * (AI_GENERATION_MAX_ATTEMPTS + 1))

    await assertion
    expect(get).toHaveBeenCalledTimes(AI_GENERATION_MAX_ATTEMPTS)
    wrapper.unmount()
  })

  it('gives up when the server keeps refusing the read rather than spinning to the timeout', async () => {
    generate.mockResolvedValue({ ai_form_completion_id: 'job-1' })
    get.mockImplementation(() => Promise.reject(httpError(404)))
    const wrapper = mountJob()

    const resultPromise = wrapper.vm.start({ prompt: 'Contact form' })
    const assertion = expect(resultPromise).rejects.toMatchObject({ status: 404 })
    await Promise.resolve()
    await vi.advanceTimersByTimeAsync(AI_GENERATION_POLL_INTERVAL_MS * 10)

    await assertion
    expect(get).toHaveBeenCalledTimes(AI_GENERATION_MAX_CONSECUTIVE_POLL_ERRORS)
    wrapper.unmount()
  })

  it('does not let a dropped connection reset a run of server refusals', async () => {
    generate.mockResolvedValue({ ai_form_completion_id: 'job-1' })
    get
      .mockRejectedValueOnce(httpError(500))
      .mockRejectedValueOnce(networkError())
      .mockRejectedValueOnce(httpError(500))
      .mockRejectedValueOnce(httpError(500))
      .mockResolvedValue({ ai_form_completion: { status: 'processing' } })
    const wrapper = mountJob()

    const resultPromise = wrapper.vm.start({ prompt: 'Contact form' })
    const assertion = expect(resultPromise).rejects.toMatchObject({ status: 500 })
    await Promise.resolve()
    await vi.advanceTimersByTimeAsync(AI_GENERATION_POLL_INTERVAL_MS * 6)

    await assertion
    expect(get).toHaveBeenCalledTimes(4)
    wrapper.unmount()
  })

  it('counts only consecutive failures, not blips spread across a long run', async () => {
    // Three minutes of polling can easily see a few unrelated hiccups. Only an
    // unbroken run of them means the server is really gone.
    const pending = { ai_form_completion: { status: 'processing' } }
    const done = {
      ai_form_completion: {
        status: 'completed',
        result: JSON.stringify({ title: 'Generated', properties: [] }),
      },
    }
    generate.mockResolvedValue({ ai_form_completion_id: 'job-1' })
    get
      .mockRejectedValueOnce(new Error('blip'))
      .mockResolvedValueOnce(pending)
      .mockRejectedValueOnce(new Error('blip'))
      .mockResolvedValueOnce(pending)
      .mockRejectedValueOnce(new Error('blip'))
      .mockResolvedValueOnce(done)
    const wrapper = mountJob()

    const resultPromise = wrapper.vm.start({ prompt: 'Contact form' })
    await Promise.resolve()
    await vi.advanceTimersByTimeAsync(AI_GENERATION_POLL_INTERVAL_MS * 6)

    await expect(resultPromise).resolves.toMatchObject({ structure: { title: 'Generated', properties: [] } })
    wrapper.unmount()
  })
})

/**
 * `cancel()` cannot settle a chain that has not reached `pollGeneration()` yet
 * — `pendingReject` is null until then — so a cancelled chain's handlers run
 * late, by which time the user may already have started another generation.
 *
 * Ungated, the stale chain reported itself idle over the running job and then,
 * in `finally`, nulled that job's `pendingReject` and cleared its poll timer.
 * The running job's promise never settled: the overlay vanished, and the
 * generation the user had been charged for became unreachable by the UI.
 */
describe('useAiGenerationJob supersession', () => {
  it('does not let a cancelled job wedge the one that replaced it', async () => {
    let acceptFirst: (value: unknown) => void = () => {}
    generate
      .mockReturnValueOnce(new Promise((resolve) => { acceptFirst = resolve }))
      .mockResolvedValueOnce({ ai_form_completion_id: 2, ai_usage: null })
    get.mockResolvedValue({
      ai_form_completion: { status: 'completed', result: '{"title":"טופס","properties":[]}' },
    })

    const wrapper = mountJob()
    const job = wrapper.vm

    // First attempt is in flight, then abandoned before the POST returns.
    const first = job.start({ prompt: 'טופס יצירת קשר' }).then(() => 'resolved', (e: Error) => e.message)
    job.cancel()

    // Second attempt starts and gets as far as polling.
    const second = job.start({ prompt: 'טופס הרשמה' }).then((r: { structure: unknown }) => r.structure, (e: Error) => e.message)
    await vi.advanceTimersByTimeAsync(0)

    // Only now does the abandoned POST answer.
    acceptFirst({ ai_form_completion_id: 1, ai_usage: null })
    await expect(first).resolves.toBe('generation_cancelled')

    // The live job must still finish: its timer and rejector survived.
    await vi.advanceTimersByTimeAsync(AI_GENERATION_POLL_INTERVAL_MS * 2)
    await expect(second).resolves.toMatchObject({ title: 'טופס' })
    expect(job.status).toBe('completed')

    wrapper.unmount()
  })
})

/**
 * A form built from an uploaded scan is the second half of an import whose
 * first half was already charged. Naming that read on the request is what lets
 * the server bill the pair once; sending the key when there is no read would
 * make a typed prompt look like something it is not.
 */
describe('useAiGenerationJob document import', () => {
  it('names the document read the form is being built from', async () => {
    generate.mockResolvedValue({ ai_form_completion_id: 'job-1' })
    const wrapper = mountJob()

    wrapper.vm.start({ prompt: 'Built from a scan', sourceCompletionId: 77 })
    await Promise.resolve()

    expect(generate).toHaveBeenCalledWith(expect.objectContaining({ source_completion_id: 77 }))
    wrapper.unmount()
  })

  it('omits the key entirely when nothing was uploaded', async () => {
    generate.mockResolvedValue({ ai_form_completion_id: 'job-1' })
    const wrapper = mountJob()

    wrapper.vm.start({ prompt: 'Typed from scratch' })
    await Promise.resolve()

    expect(generate.mock.calls[0][0]).not.toHaveProperty('source_completion_id')
    wrapper.unmount()
  })
})

describe('useAiGenerationJob picking a run back up', () => {
  const completed = {
    ai_form_completion: {
      status: 'completed',
      result: JSON.stringify({ title: 'Generated', properties: [] }),
      form_id: null,
    },
  }

  it('tells the caller the moment the server accepts the job, once', async () => {
    generate.mockResolvedValue({ ai_form_completion_id: 'job-1' })
    get.mockResolvedValue({ ai_form_completion: { status: 'processing' } })
    const onAccepted = vi.fn()
    const wrapper = mountJob()

    wrapper.vm.start({ prompt: 'Contact form', onAccepted }).catch(() => {})
    await Promise.resolve()
    await Promise.resolve()

    expect(onAccepted).toHaveBeenCalledTimes(1)
    expect(onAccepted).toHaveBeenCalledWith({ completionId: 'job-1', presentationStyle: 'classic' })
    await vi.advanceTimersByTimeAsync(AI_GENERATION_POLL_INTERVAL_MS * 3)
    expect(onAccepted).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  // Nobody chose on the switch and the description asked for one question at
  // a time: the server builds focused and says so, and the caller hears the
  // style it settled on rather than the one it sent.
  it('sends who chose the style and reports the style the server settled on', async () => {
    generate.mockResolvedValue({ ai_form_completion_id: 'job-1', presentation_style: 'focused' })
    get.mockResolvedValue({ ai_form_completion: { status: 'processing' } })
    const onAccepted = vi.fn()
    const wrapper = mountJob()

    wrapper.vm.start({
      prompt: 'שאלה אחת בכל פעם',
      presentationStyle: 'classic',
      presentationStyleSource: 'default',
      onAccepted,
    }).catch(() => {})
    await Promise.resolve()
    await Promise.resolve()

    expect(generate).toHaveBeenCalledWith({
      form_prompt: 'שאלה אחת בכל פעם',
      generation_params: { presentation_style: 'classic', presentation_style_source: 'default' },
    })
    expect(onAccepted).toHaveBeenCalledWith({ completionId: 'job-1', presentationStyle: 'focused' })
    wrapper.unmount()
  })

  it('does not let the caller\'s bookkeeping fail the run', async () => {
    generate.mockResolvedValue({ ai_form_completion_id: 'job-1' })
    get.mockResolvedValue(completed)
    const wrapper = mountJob()

    const run = wrapper.vm.start({ prompt: 'Contact form', onAccepted: () => { throw new Error('storage is full') } })
    await vi.advanceTimersByTimeAsync(AI_GENERATION_POLL_INTERVAL_MS)

    await expect(run).resolves.toMatchObject({ completionId: 'job-1' })
    wrapper.unmount()
  })

  it('still hands over the id of a job accepted after its screen went away', async () => {
    // Generate pressed, then a link followed before the answer came back. The
    // server runs and charges it all the same.
    let accept!: (value: unknown) => void
    generate.mockImplementation(() => new Promise((resolve) => { accept = resolve }))
    const onAccepted = vi.fn()
    const wrapper = mountJob()

    wrapper.vm.start({ prompt: 'Contact form', onAccepted })
    await Promise.resolve()
    wrapper.unmount()
    accept({ ai_form_completion_id: 'job-9' })
    await vi.advanceTimersByTimeAsync(0)

    expect(onAccepted).toHaveBeenCalledWith({ completionId: 'job-9', presentationStyle: 'classic' })
    expect(get).not.toHaveBeenCalled()
  })

  it('does not hand over a job the person stopped before it was accepted', async () => {
    let accept!: (value: unknown) => void
    generate.mockImplementation(() => new Promise((resolve) => { accept = resolve }))
    const onAccepted = vi.fn()
    const wrapper = mountJob()

    wrapper.vm.start({ prompt: 'Contact form', onAccepted }).catch(() => {})
    await Promise.resolve()
    wrapper.vm.cancel()
    wrapper.unmount()
    accept({ ai_form_completion_id: 'job-9' })
    await vi.advanceTimersByTimeAsync(0)

    expect(onAccepted).not.toHaveBeenCalled()
  })

  it('says which files a run stopped too late used up', async () => {
    // Stopped while the request was in flight: the server took it, charged it
    // and consumed the files, so offering them again would fail the next run.
    let accept!: (value: unknown) => void
    generate.mockImplementation(() => new Promise((resolve) => { accept = resolve }))
    const onAccepted = vi.fn()
    const onAcceptedAfterCancel = vi.fn()
    const wrapper = mountJob()

    wrapper.vm.start({ prompt: '', attachmentIds: ['file-1'], onAccepted, onAcceptedAfterCancel }).catch(() => {})
    await Promise.resolve()
    wrapper.vm.cancel()
    accept({ ai_form_completion_id: 'job-9', ai_usage: null })
    await vi.advanceTimersByTimeAsync(0)

    expect(onAccepted).not.toHaveBeenCalled()
    expect(onAcceptedAfterCancel).toHaveBeenCalledWith({ completionId: 'job-9', attachmentIds: ['file-1'] })
    wrapper.unmount()
  })

  it('reads at once rather than an interval later, without asking for the job again', async () => {
    get.mockResolvedValue(completed)
    const wrapper = mountJob()

    const run = wrapper.vm.resume({ completionId: 'job-1', acceptedAt: Date.now() - 50_000 })
    expect(wrapper.vm.status).toBe('generating')
    // Accepted on the earlier page load: the files it staged are spent.
    expect(wrapper.vm.wasAccepted).toBe(true)
    expect(wrapper.vm.elapsedSeconds).toBe(50)
    await vi.advanceTimersByTimeAsync(0)

    await expect(run).resolves.toEqual({
      structure: { title: 'Generated', properties: [] },
      completionId: 'job-1',
    })
    expect(get).toHaveBeenCalledTimes(1)
    expect(generate).not.toHaveBeenCalled()
    expect(wrapper.vm.status).toBe('completed')
    wrapper.unmount()
  })

  it('keeps only what is left of the original deadline', async () => {
    get.mockResolvedValue({ ai_form_completion: { status: 'processing' } })
    const wrapper = mountJob()
    const spentAttempts = 200

    const run = wrapper.vm.resume({
      completionId: 'job-1',
      acceptedAt: Date.now() - spentAttempts * AI_GENERATION_POLL_INTERVAL_MS,
    })
    const settled = expect(run).rejects.toThrow('generation_timeout')
    await vi.advanceTimersByTimeAsync(AI_GENERATION_MAX_ATTEMPTS * AI_GENERATION_POLL_INTERVAL_MS)
    await settled

    expect(get).toHaveBeenCalledTimes(AI_GENERATION_MAX_ATTEMPTS - spentAttempts)
    wrapper.unmount()
  })

  it('gives a run from long ago a last minute to answer, whatever the clock says', async () => {
    get.mockResolvedValue({ ai_form_completion: { status: 'processing' } })
    const wrapper = mountJob()

    const run = wrapper.vm.resume({ completionId: 'job-1', acceptedAt: Date.now() - 24 * 60 * 60 * 1000 })
    const settled = expect(run).rejects.toThrow('generation_timeout')
    await vi.advanceTimersByTimeAsync(AI_GENERATION_MAX_ATTEMPTS * AI_GENERATION_POLL_INTERVAL_MS)
    await settled

    expect(get).toHaveBeenCalledTimes(AI_GENERATION_MIN_RESUME_ATTEMPTS)
    wrapper.unmount()
  })

  it('stands down rather than open a second copy of a form already saved', async () => {
    get.mockResolvedValue({ ai_form_completion: { ...completed.ai_form_completion, form_id: 311 } })
    const wrapper = mountJob()

    const run = wrapper.vm.resume({ completionId: 'job-1', acceptedAt: Date.now() })
    const settled = expect(run).rejects.toThrow('generation_already_saved')
    await vi.advanceTimersByTimeAsync(0)
    await settled
    wrapper.unmount()
  })

  it.each([403, 404])('stands down at once on a %s rather than retrying a run that is not there', async (status) => {
    get.mockRejectedValue(httpError(status))
    const wrapper = mountJob()

    const run = wrapper.vm.resume({ completionId: 'job-1', acceptedAt: Date.now() })
    const settled = expect(run).rejects.toThrow('generation_unavailable')
    await vi.advanceTimersByTimeAsync(0)
    await settled

    expect(get).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  it('rides out a dropped connection on the way back like any other run', async () => {
    get
      .mockRejectedValueOnce(networkError())
      .mockResolvedValue(completed)
    const wrapper = mountJob()

    const run = wrapper.vm.resume({ completionId: 'job-1', acceptedAt: Date.now() })
    await vi.advanceTimersByTimeAsync(AI_GENERATION_POLL_INTERVAL_MS)

    await expect(run).resolves.toMatchObject({ completionId: 'job-1' })
    wrapper.unmount()
  })

  it('carries a real failure through, with its reason', async () => {
    get.mockResolvedValue({ ai_form_completion: { status: 'failed', error_code: 'ai_busy', error: 'Busy' } })
    const wrapper = mountJob()

    const run = wrapper.vm.resume({ completionId: 'job-1', acceptedAt: Date.now() })
    const settled = expect(run).rejects.toMatchObject({ message: 'generation_failed', data: { code: 'ai_busy' } })
    await vi.advanceTimersByTimeAsync(0)
    await settled
    expect(wrapper.vm.status).toBe('error')
    wrapper.unmount()
  })

  it('can be stopped like a fresh run', async () => {
    get.mockResolvedValue({ ai_form_completion: { status: 'processing' } })
    const wrapper = mountJob()

    const run = wrapper.vm.resume({ completionId: 'job-1', acceptedAt: Date.now() })
    const settled = expect(run).rejects.toThrow('generation_cancelled')
    wrapper.vm.cancel()
    await settled
    expect(wrapper.vm.status).toBe('idle')
    wrapper.unmount()
  })
})
