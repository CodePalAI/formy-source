import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { createFetch } from 'ofetch'
import {
  MAINTENANCE_CODE,
  createMaintenanceRetry,
  maintenanceRetryDelay,
  plannedMaintenance,
} from '~/lib/api-maintenance.js'

/**
 * While a full writer drain empties the API, the load balancer answers
 * formy.co.il/api/* itself with a fixed 503 (scripts/native-entitlement-seal.sh).
 * A re-seal no longer drains; it freezes billing writes (billing-updating.test.ts).
 * The browser
 * must recognise it, say Formy is being updated, and ask again on its own.
 */
const script = readFileSync(new URL('../../../scripts/native-entitlement-seal.sh', import.meta.url), 'utf8')
const scriptRetryAfter = Number(script.match(/^MAINTENANCE_RETRY_AFTER=(\d+)$/m)?.[1])
const ALB_BODY = JSON.stringify({
  code: MAINTENANCE_CODE,
  retry_after: scriptRetryAfter,
  message: 'Formy is being updated. Please try again in a few minutes.',
})

const fetchError = (status: number, body: string, contentType = 'application/json') => {
  const fetch = createFetch({
    fetch: () => Promise.resolve(new Response(body, { status, headers: { 'Content-Type': contentType } })),
  })
  return fetch('https://formy.co.il/api/forms/abc', { retry: false }).catch((error) => error)
}

describe('the load balancer rule and the browser agree', () => {
  it('reads the code and the wait the seal script puts in its fixed response', () => {
    expect(script).toContain(`code: "${MAINTENANCE_CODE}"`)
    expect(scriptRetryAfter).toBeGreaterThan(0)
  })

  it('recognises the fixed response as ofetch hands it over', async () => {
    const error = await fetchError(503, ALB_BODY)

    expect(plannedMaintenance(error)).toEqual({ retryAfter: scriptRetryAfter })
  })
})

describe('plannedMaintenance', () => {
  it.each([
    ['statusCode and data', { statusCode: 503, data: { code: 'maintenance', retry_after: 45 } }],
    ['status and data', { status: 503, data: { code: 'maintenance', retry_after: 45 } }],
    ['response.status and response._data', { response: { status: 503, _data: { code: 'maintenance', retry_after: 45 } } }],
    ['a body left as text', { statusCode: 503, data: '{"code":"maintenance","retry_after":45}' }],
    ['an error that wraps one', { message: 'wrapped', cause: { statusCode: 503, data: { code: 'maintenance', retry_after: 45 } } }],
  ])('reads it off %s', (_label: string, error: unknown) => {
    expect(plannedMaintenance(error)).toEqual({ retryAfter: 45 })
  })

  it('takes 30 seconds when the body names no usable wait', () => {
    for (const retryAfter of [undefined, null, 0, -5, 'soon']) {
      expect(plannedMaintenance({ statusCode: 503, data: { code: 'maintenance', retry_after: retryAfter } })).toEqual({ retryAfter: 30 })
    }
  })

  it.each([
    ['an outage', { statusCode: 503 }],
    ['a bare gateway page', { statusCode: 503, data: '<html>503 Service Temporarily Unavailable</html>' }],
    ['another 503 code', { statusCode: 503, data: { code: 'studio_starting', retry_after: 15 } }],
    ['the code on another status', { statusCode: 502, data: { code: 'maintenance' } }],
    ['a network failure', new Error('Failed to fetch')],
    ['nothing', null],
    ['a string', 'maintenance'],
  ])('is null for %s', (_label: string, error: unknown) => {
    expect(plannedMaintenance(error)).toBeNull()
  })

  it('is null for an HTML 503 through ofetch', async () => {
    expect(plannedMaintenance(await fetchError(503, '<html>503</html>', 'text/html'))).toBeNull()
  })
})

describe('maintenanceRetryDelay', () => {
  it('waits what was asked, within 30 to 60 seconds', () => {
    expect(maintenanceRetryDelay(30)).toBe(30_000)
    expect(maintenanceRetryDelay(45)).toBe(45_000)
    expect(maintenanceRetryDelay(5)).toBe(30_000)
    expect(maintenanceRetryDelay(600)).toBe(60_000)
    expect(maintenanceRetryDelay(Number.NaN)).toBe(30_000)
  })

  it('waits half as long again after each attempt, never past a minute', () => {
    expect([0, 1, 2, 3, 10].map((attempt) => maintenanceRetryDelay(30, attempt))).toEqual([30_000, 45_000, 60_000, 60_000, 60_000])
  })
})

describe('createMaintenanceRetry', () => {
  const maintenance = { statusCode: 503, data: { code: 'maintenance', retry_after: 30 } }
  let page: EventTarget & { hidden: boolean }

  beforeEach(() => {
    vi.useFakeTimers()
    page = Object.assign(new EventTarget(), { hidden: false })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  const showPage = (hidden: boolean) => {
    page.hidden = hidden
    page.dispatchEvent(new Event('visibilitychange'))
  }

  it('asks again after the wait, and stops once the form gets through', async () => {
    const retry = vi.fn().mockResolvedValueOnce(maintenance).mockResolvedValueOnce(null)
    const retrying = createMaintenanceRetry({ retry, document: page })

    retrying.start({ retryAfter: 30 })
    await vi.advanceTimersByTimeAsync(29_999)
    expect(retry).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1)
    expect(retry).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(45_000)
    expect(retry).toHaveBeenCalledTimes(2)
    expect(retrying.running).toBe(false)

    await vi.advanceTimersByTimeAsync(600_000)
    expect(retry).toHaveBeenCalledTimes(2)
  })

  it('backs off while the maintenance lasts', async () => {
    const retry = vi.fn()
    const retrying = createMaintenanceRetry({ retry, document: page })

    retrying.start({ retryAfter: 30 })
    const calledAt: number[] = []
    retry.mockImplementation(() => {
      calledAt.push(Date.now())
      return Promise.resolve(maintenance)
    })
    const start = Date.now()
    await vi.advanceTimersByTimeAsync(30_000 + 45_000 + 60_000 + 60_000)

    expect(calledAt.map((at) => at - start)).toEqual([30_000, 75_000, 135_000, 195_000])
    retrying.stop()
  })

  it('stops when the attempt meets anything but maintenance, so the page shows what it got', async () => {
    const retry = vi.fn().mockResolvedValue({ statusCode: 500 })
    const retrying = createMaintenanceRetry({ retry, document: page })

    retrying.start({ retryAfter: 30 })
    await vi.advanceTimersByTimeAsync(30_000)

    expect(retry).toHaveBeenCalledTimes(1)
    expect(retrying.running).toBe(false)
  })

  it('asks nothing while the page is hidden, and asks at once when it is shown', async () => {
    const retry = vi.fn().mockResolvedValue(null)
    const retrying = createMaintenanceRetry({ retry, document: page })

    retrying.start({ retryAfter: 30 })
    showPage(true)
    await vi.advanceTimersByTimeAsync(600_000)
    expect(retry).not.toHaveBeenCalled()

    showPage(false)
    await vi.advanceTimersByTimeAsync(0)
    expect(retry).toHaveBeenCalledTimes(1)
    expect(retrying.running).toBe(false)
  })

  it('waits for a manual retry in flight rather than racing it', async () => {
    let busy = true
    const retry = vi.fn().mockResolvedValue(null)
    const retrying = createMaintenanceRetry({ retry, busy: () => busy, document: page })

    retrying.start({ retryAfter: 30 })
    await vi.advanceTimersByTimeAsync(30_000)
    expect(retry).not.toHaveBeenCalled()

    busy = false
    await vi.advanceTimersByTimeAsync(30_000)
    expect(retry).toHaveBeenCalledTimes(1)
  })

  it('does nothing more once stopped, nor listens to the page', async () => {
    const retry = vi.fn().mockResolvedValue(maintenance)
    const removeEventListener = vi.spyOn(page, 'removeEventListener')
    const retrying = createMaintenanceRetry({ retry, document: page })

    retrying.start({ retryAfter: 30 })
    retrying.stop()
    await vi.advanceTimersByTimeAsync(600_000)
    showPage(false)
    await vi.advanceTimersByTimeAsync(0)

    expect(retry).not.toHaveBeenCalled()
    expect(removeEventListener).toHaveBeenCalledWith('visibilitychange', expect.any(Function))
  })

  it('keeps its schedule when started again while it runs', async () => {
    const retry = vi.fn().mockResolvedValue(maintenance)
    const retrying = createMaintenanceRetry({ retry, document: page })

    retrying.start({ retryAfter: 30 })
    await vi.advanceTimersByTimeAsync(20_000)
    retrying.start({ retryAfter: 30 })
    await vi.advanceTimersByTimeAsync(10_000)

    expect(retry).toHaveBeenCalledTimes(1)
    retrying.stop()
  })

  it('does not start without maintenance', async () => {
    const retry = vi.fn()
    const retrying = createMaintenanceRetry({ retry, document: page })

    retrying.start(null)
    await vi.advanceTimersByTimeAsync(600_000)

    expect(retrying.running).toBe(false)
    expect(retry).not.toHaveBeenCalled()
  })
})
