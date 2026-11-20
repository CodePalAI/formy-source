import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createFetch } from 'ofetch'
import { QueryClient } from '@tanstack/vue-query'
import {
  STARTING_RETRY_AFTER_MS,
  STARTING_RETRY_LIMIT,
  isStudioPaused,
  isStudioRequest,
  isStudioStarting,
  noteStudioResponse,
  readWakeAnswer,
  retryWhileStarting,
  startingRetryAfterMs,
  startingRetryDelay,
  studioPowerSignals,
  whileStarting,
} from '../../lib/studio/power.js'
import { getOpnRequestsOptions } from '../../composables/useOpnApi.js'

vi.mock('~/lib/utils.js', () => ({
  getDomain: vi.fn(),
  getHost: vi.fn(),
  customDomainUsed: () => false,
}))
vi.mock('~/lib/audit/visitor.js', () => ({
  VISITOR_HEADER: 'X-Formy-Visitor',
  readVisitorId: () => null,
}))
vi.mock('~/lib/sentry/apiFailure.js', () => ({
  isApplicationGatewayRefusal: () => true,
  isUnreportedGatewayFailure: () => false,
  reportGatewayFailure: vi.fn(),
  willRetryFetch: () => false,
  gatewayRetryDelay: () => 0,
}))

/**
 * Document Studio's power switch as the browser meets it: a waking engine
 * (503 `studio_starting`) is waited out for reads, a closed studio (403
 * `studio_paused`) is told apart from a refusal, and whichever page's call
 * meets either, the shell hears of it once.
 */

function starting(extra: Record<string, unknown> = {}, headers?: Record<string, string>) {
  return {
    status: 503,
    data: { message: 'הסטודיו מתעורר', code: 'studio_starting', ...extra },
    response: headers ? { headers: new Headers(headers) } : undefined,
  }
}

describe('studio power responses', () => {
  it('tells a waking engine and a closed studio apart from other failures', () => {
    expect(isStudioStarting(starting())).toBe(true)
    expect(isStudioStarting({ statusCode: 503, response: { _data: { code: 'studio_starting' } } })).toBe(true)
    expect(isStudioStarting({ status: 503, data: { message: 'Service Unavailable' } })).toBe(false)
    expect(isStudioStarting({ status: 500, data: { code: 'studio_starting' } })).toBe(false)

    expect(isStudioPaused({ status: 403, data: { code: 'studio_paused' } })).toBe(true)
    expect(isStudioPaused({ status: 403, data: { message: 'Forbidden' } })).toBe(false)
    expect(isStudioPaused({ status: 503, data: { code: 'studio_paused' } })).toBe(false)
  })

  it('waits as long as the server asks, from the body or the header, within bounds', () => {
    expect(startingRetryAfterMs(starting({ retry_after: 15 }))).toBe(15_000)
    expect(startingRetryAfterMs(starting({}, { 'Retry-After': '20' }))).toBe(20_000)
    expect(startingRetryAfterMs(starting())).toBe(STARTING_RETRY_AFTER_MS)
    expect(startingRetryAfterMs(starting({ retry_after: 0.2 }))).toBe(1000)
    expect(startingRetryAfterMs(starting({ retry_after: 3600 }))).toBe(60_000)
    expect(startingRetryAfterMs(starting({ retry_after: 'soon' }))).toBe(STARTING_RETRY_AFTER_MS)
  })

  it('retries a waking engine a bounded number of times and leaves other errors to the query', () => {
    const own = vi.fn((count: number) => count < 1)
    const retry = retryWhileStarting(own)

    expect(retry(0, starting())).toBe(true)
    expect(retry(STARTING_RETRY_LIMIT - 1, starting())).toBe(true)
    expect(retry(STARTING_RETRY_LIMIT, starting())).toBe(false)
    expect(own).not.toHaveBeenCalled()

    const outage = { status: 502 }
    expect(retry(0, outage)).toBe(true)
    expect(retry(1, outage)).toBe(false)
    expect(own).toHaveBeenCalledWith(1, outage)

    expect(retryWhileStarting(2)(1, { status: 500 })).toBe(true)
    expect(retryWhileStarting(2)(2, { status: 500 })).toBe(false)
    expect(retryWhileStarting()(0, { status: 500 })).toBe(false)
    // Twelve waits of fifteen seconds: past the engine's one-to-two-minute start.
    expect(STARTING_RETRY_LIMIT * STARTING_RETRY_AFTER_MS).toBeGreaterThanOrEqual(150_000)
  })

  it("uses the server's wait for a waking engine and the usual back-off otherwise", () => {
    expect(startingRetryDelay(0, starting({ retry_after: 15 }))).toBe(15_000)
    expect(startingRetryDelay(5, starting({ retry_after: 15 }))).toBe(15_000)
    expect(startingRetryDelay(0, { status: 500 })).toBe(1000)
    expect(startingRetryDelay(2, { status: 500 })).toBe(4000)
    expect(startingRetryDelay(10, { status: 500 })).toBe(30_000)
  })

  describe('whileStarting', () => {
    beforeEach(() => {
      vi.useFakeTimers()
    })

    afterEach(() => {
      vi.useRealTimers()
    })

    it("asks again after the server's wait until the engine answers", async () => {
      const request = vi.fn()
        .mockRejectedValueOnce(starting({ retry_after: 20 }))
        .mockRejectedValueOnce(starting())
        .mockResolvedValueOnce({ pages: ['one'] })
      const answer = whileStarting(request)

      await vi.advanceTimersByTimeAsync(0)
      expect(request).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(19_999)
      expect(request).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(1)
      expect(request).toHaveBeenCalledTimes(2)
      await vi.advanceTimersByTimeAsync(STARTING_RETRY_AFTER_MS)
      await expect(answer).resolves.toEqual({ pages: ['one'] })
      expect(request).toHaveBeenCalledTimes(3)
    })

    it('gives up with the starting answer after its limit', async () => {
      const waking = starting()
      const request = vi.fn().mockRejectedValue(waking)
      const answer = whileStarting(request, { limit: 2 })
      const settled = expect(answer).rejects.toBe(waking)

      await vi.advanceTimersByTimeAsync(STARTING_RETRY_AFTER_MS * 5)
      await settled
      expect(request).toHaveBeenCalledTimes(3)
    })

    it('leaves every other answer alone', async () => {
      const failure = { status: 503, data: { code: 'preview_failed' } }
      const request = vi.fn().mockRejectedValue(failure)

      await expect(whileStarting(request)).rejects.toBe(failure)
      expect(request).toHaveBeenCalledTimes(1)
      expect(vi.getTimerCount()).toBe(0)
    })

    it('stops waiting the moment it is aborted', async () => {
      const waking = starting()
      const request = vi.fn().mockRejectedValue(waking)
      const controller = new AbortController()
      const answer = whileStarting(request, { signal: controller.signal })
      const settled = expect(answer).rejects.toBe(waking)

      await vi.advanceTimersByTimeAsync(STARTING_RETRY_AFTER_MS / 2)
      controller.abort()
      await settled
      expect(vi.getTimerCount()).toBe(0)
      await vi.advanceTimersByTimeAsync(STARTING_RETRY_AFTER_MS * 2)
      expect(request).toHaveBeenCalledTimes(1)
    })

    it('does not wait for a call already aborted', async () => {
      const waking = starting()
      const controller = new AbortController()
      controller.abort()

      await expect(whileStarting(() => Promise.reject(waking), { signal: controller.signal })).rejects.toBe(waking)
      expect(vi.getTimerCount()).toBe(0)
    })
  })

  it('reads the wake answer defensively', () => {
    expect(readWakeAnswer({ power: { managed: true, state: 'starting' } })).toEqual({ managed: true, state: 'starting', waking: true })
    expect(readWakeAnswer({ power: { managed: true, state: 'asleep' } })).toEqual({ managed: true, state: 'asleep', waking: true })
    expect(readWakeAnswer({ power: { managed: true, state: 'ready' } })).toEqual({ managed: true, state: 'ready', waking: false })
    // Unmanaged (the deploy's own capacity, local, CI): nothing to wait for.
    expect(readWakeAnswer({ power: { managed: false, state: 'asleep' } })).toEqual({ managed: false, state: 'ready', waking: false })
    expect(readWakeAnswer({ power: { managed: true, state: 'melting' } }).waking).toBe(false)
    expect(readWakeAnswer(null).waking).toBe(false)
  })

  it('knows a studio request by its path', () => {
    expect(isStudioRequest('/studio/12/documents')).toBe(true)
    expect(isStudioRequest('/admin/studio-power')).toBe(false)
    expect(isStudioRequest('/forms/studio/12')).toBe(false)
    expect(isStudioRequest(null)).toBe(false)
  })

  it('counts each power code once and ignores everything else', () => {
    const before = { ...studioPowerSignals.value }
    noteStudioResponse(503, { code: 'studio_starting' })
    noteStudioResponse(403, { code: 'studio_paused' })
    noteStudioResponse(403, { message: 'Forbidden' })
    noteStudioResponse(503, { code: 'studio_paused' })
    noteStudioResponse(500, null)
    expect(studioPowerSignals.value).toEqual({ starting: before.starting + 1, paused: before.paused + 1 })
  })
})

describe('studio power through the fetch layer', () => {
  let quiet: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    vi.stubGlobal('useRuntimeConfig', () => ({ public: { apiBase: 'https://api.example.test' } }))
    vi.stubGlobal('useCurrentActor', () => ({ token: { value: null } }))
    // The fetch layer asks whether this tab refuses the session's token (composables/useRefusedToken.js): it does not here
    vi.stubGlobal('useRefusedToken', () => ({ isRefused: { value: false } }))
    // The fetch layer logs every 5xx; these 503s are the point of the test.
    quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    quiet.mockRestore()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  function answering(status: number, body: Record<string, unknown>, headers: Record<string, string> = {}) {
    return vi.fn(() => Promise.resolve(new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json', ...headers },
    })))
  }

  it('tells the shell when any studio call meets a closed studio, and still rejects the caller', async () => {
    const fetch = createFetch({ fetch: answering(403, { message: 'סגור זמנית', code: 'studio_paused' }) })
    const before = studioPowerSignals.value.paused

    await expect(fetch('/studio/12/templates', getOpnRequestsOptions('/studio/12/templates', { retry: 0 })))
      .rejects.toMatchObject({ status: 403 })
    expect(studioPowerSignals.value.paused).toBe(before + 1)

    await expect(fetch('/admin/studio-power', getOpnRequestsOptions('/admin/studio-power', { retry: 0 })))
      .rejects.toMatchObject({ status: 403 })
    expect(studioPowerSignals.value.paused).toBe(before + 1)
  })

  it('tells the shell when a studio call meets a waking engine', async () => {
    const fetch = createFetch({ fetch: answering(503, { message: 'מתעורר', code: 'studio_starting', retry_after: 15 }, { 'Retry-After': '15' }) })
    const before = studioPowerSignals.value.starting

    await expect(fetch('/studio/12/templates/4/test', getOpnRequestsOptions('/studio/12/templates/4/test', { method: 'POST', retry: 0 })))
      .rejects.toMatchObject({ status: 503, data: { code: 'studio_starting' } })
    expect(studioPowerSignals.value.starting).toBe(before + 1)
  })

  it('reads a page again after the wait while the engine starts, then gets it', async () => {
    vi.useFakeTimers()
    const transport = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: 'studio_starting', pages: [] }), { status: 503, headers: { 'Content-Type': 'application/json' } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: 'studio_starting', pages: [] }), { status: 503, headers: { 'Content-Type': 'application/json' } }))
      .mockResolvedValue(new Response(JSON.stringify({ pages: [{ number: 1 }] }), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    const fetch = createFetch({ fetch: transport })
    const client = new QueryClient()
    const path = '/studio/12/documents/3/versions/4/pages'

    const result = client.fetchQuery({
      queryKey: ['pages'],
      queryFn: () => fetch(path, getOpnRequestsOptions(path, { retry: 0 })),
      retry: retryWhileStarting((count: number) => count < 1),
      retryDelay: startingRetryDelay,
    })

    await vi.advanceTimersByTimeAsync(0)
    expect(transport).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(STARTING_RETRY_AFTER_MS - 1)
    expect(transport).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(transport).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(STARTING_RETRY_AFTER_MS)
    await expect(result).resolves.toEqual({ pages: [{ number: 1 }] })
    expect(transport).toHaveBeenCalledTimes(3)
    client.clear()
  })

  it('gives up on an engine that never wakes after the bounded number of tries', async () => {
    vi.useFakeTimers()
    const transport = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ code: 'studio_starting' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json' },
    })))
    const fetch = createFetch({ fetch: transport })
    const client = new QueryClient()
    const path = '/studio/12/documents/3/versions/4/pages'

    const result = client.fetchQuery({
      queryKey: ['pages-never'],
      queryFn: () => fetch(path, getOpnRequestsOptions(path, { retry: 0 })),
      retry: retryWhileStarting(false),
      retryDelay: startingRetryDelay,
    })
    const settled = expect(result).rejects.toMatchObject({ status: 503 })

    await vi.advanceTimersByTimeAsync(STARTING_RETRY_LIMIT * STARTING_RETRY_AFTER_MS + 1000)
    await settled
    expect(transport).toHaveBeenCalledTimes(STARTING_RETRY_LIMIT + 1)
    client.clear()
  })
})
