import { afterEach, describe, expect, it, vi } from 'vitest'
import { retryRateLimitedRequest } from '../e2e/helpers/rate-limited-request'

const response = (status: number, retryAfter?: string) => ({
  status: () => status,
  headers: (): Record<string, string> => retryAfter === undefined ? {} : { 'retry-after': retryAfter },
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('owned fixture rate-limit recovery', () => {
  it.each([200, 401, 500])('returns HTTP %i without retrying or masking it', async status => {
    const result = response(status)
    const send = vi.fn().mockResolvedValue(result)
    expect(await retryRateLimitedRequest(send)).toBe(result)
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('does not retry transport failures with unknown mutation outcomes', async () => {
    const send = vi.fn().mockRejectedValue(new Error('connection closed'))
    await expect(retryRateLimitedRequest(send)).rejects.toThrow('connection closed')
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('honors Retry-After and revalidates before retrying once', async () => {
    vi.useFakeTimers()
    vi.spyOn(console, 'info').mockImplementation(() => {})
    const events: string[] = []
    const result = response(200)
    const send = vi.fn()
      .mockImplementationOnce(async () => {
        events.push('throttled')
        return response(429, '2')
      })
      .mockImplementationOnce(async () => {
        events.push('retried')
        return result
      })
    const pending = retryRateLimitedRequest(send, async () => { events.push('revalidated') })
    await vi.advanceTimersByTimeAsync(2999)
    expect(events).toEqual(['throttled'])
    await vi.advanceTimersByTimeAsync(1)
    expect(await pending).toBe(result)
    expect(events).toEqual(['throttled', 'revalidated', 'retried'])
    expect(send).toHaveBeenCalledTimes(2)
  })

  it('surfaces repeated throttling instead of looping', async () => {
    vi.useFakeTimers()
    vi.spyOn(console, 'info').mockImplementation(() => {})
    const result = response(429, '0')
    const send = vi.fn().mockResolvedValue(result)
    const pending = retryRateLimitedRequest(send)
    await vi.runAllTimersAsync()
    expect(await pending).toBe(result)
    expect(send).toHaveBeenCalledTimes(2)
  })

  it.each([undefined, 'invalid', '-1', '61'])('rejects unsupported Retry-After %s', async header => {
    const send = vi.fn().mockResolvedValue(response(429, header))
    await expect(retryRateLimitedRequest(send)).rejects.toThrow('unsupported Retry-After')
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('refuses the retry when ownership revalidation fails', async () => {
    vi.useFakeTimers()
    vi.spyOn(console, 'info').mockImplementation(() => {})
    const send = vi.fn().mockResolvedValue(response(429, '0'))
    const revalidate = vi.fn().mockRejectedValue(new Error('fixture identity changed'))
    const pending = expect(retryRateLimitedRequest(send, revalidate)).rejects.toThrow('fixture identity changed')
    await vi.runAllTimersAsync()
    await pending
    expect(send).toHaveBeenCalledTimes(1)
  })
})
