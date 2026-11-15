import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createFetch } from 'ofetch'

const reported = vi.hoisted(() => vi.fn())

vi.mock('~/lib/sentry/apiFailure.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/sentry/apiFailure.js')>()),
  reportGatewayFailure: reported,
}))
vi.mock('~/lib/utils.js', () => ({
  getDomain: vi.fn(),
  getHost: vi.fn(),
  customDomainUsed: () => false,
}))
vi.mock('~/lib/audit/visitor.js', () => ({
  VISITOR_HEADER: 'X-Formy-Visitor',
  readVisitorId: () => null,
}))

const { getOpnRequestsOptions } = await import('../../composables/useOpnApi.js')

/**
 * ofetch runs the response hook on every attempt, and asks a GET again once
 * after a 503: the gateway failure used to be reported twice for every
 * request, and the retry went out at once into the same gap (FORMY-PHP-48).
 */
beforeEach(() => {
  reported.mockClear()
  vi.useFakeTimers()
  vi.stubGlobal('useRuntimeConfig', () => ({ public: { apiBase: 'https://api.example.test' } }))
  vi.stubGlobal('useCurrentActor', () => ({ token: { value: null } }))
  vi.stubGlobal('useRefusedToken', () => ({ isRefused: { value: false } }))
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const gatewayPage = () => new Response('<html><body><center><h1>503 Service Temporarily Unavailable</h1></center></body></html>', {
  status: 503,
  headers: { 'Content-Type': 'text/html' },
})

describe('gateway failures through the API fetch', () => {
  it('reports a GET once, after its retry failed too, and waits before retrying', async () => {
    const transport = vi.fn(() => Promise.resolve(gatewayPage()))
    const fetch = createFetch({ fetch: transport })
    vi.spyOn(console, 'error').mockImplementation(() => {})

    const request = fetch('/content/feature-flags', getOpnRequestsOptions('/content/feature-flags', {}))
    const settled = request.catch((error) => error)

    await vi.advanceTimersByTimeAsync(0)
    expect(transport).toHaveBeenCalledTimes(1)
    expect(reported).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1000)
    expect(transport).toHaveBeenCalledTimes(2)

    expect(await settled).toMatchObject({ status: 503 })
    expect(reported).toHaveBeenCalledTimes(1)
    expect(reported).toHaveBeenCalledWith(expect.objectContaining({ status: 503 }))
  })

  it('reports nothing when the retry gets through', async () => {
    const transport = vi.fn()
      .mockResolvedValueOnce(gatewayPage())
      .mockResolvedValueOnce(new Response('{"ok":true}', { headers: { 'Content-Type': 'application/json' } }))
    const fetch = createFetch({ fetch: transport })
    vi.spyOn(console, 'error').mockImplementation(() => {})

    const request = fetch('/content/feature-flags', getOpnRequestsOptions('/content/feature-flags', {}))
    await vi.advanceTimersByTimeAsync(1000)

    await expect(request).resolves.toEqual({ ok: true })
    expect(reported).not.toHaveBeenCalled()
  })

  it('reports a request with a body at once, which ofetch never sends twice', async () => {
    const transport = vi.fn(() => Promise.resolve(gatewayPage()))
    const fetch = createFetch({ fetch: transport })
    vi.spyOn(console, 'error').mockImplementation(() => {})

    await expect(fetch('/forms', getOpnRequestsOptions('/forms', { method: 'POST', body: { a: 1 } }))).rejects.toMatchObject({ status: 503 })
    expect(transport).toHaveBeenCalledTimes(1)
    expect(reported).toHaveBeenCalledTimes(1)
  })

  // The fixed response the load balancer's maintenance rule sends while a full
  // writer drain empties the API (scripts/native-entitlement-seal.sh): planned,
  // so never an outage.
  const maintenancePage = () => new Response('{"code":"maintenance","retry_after":30,"message":"Formy is being updated. Please try again in a few minutes."}', {
    status: 503,
    headers: { 'Content-Type': 'application/json' },
  })

  it('never reports planned maintenance, and hands the caller its code', async () => {
    const transport = vi.fn(() => Promise.resolve(maintenancePage()))
    const fetch = createFetch({ fetch: transport })
    vi.spyOn(console, 'error').mockImplementation(() => {})

    const settled = fetch('/content/feature-flags', getOpnRequestsOptions('/content/feature-flags', {})).catch((error) => error)
    await vi.advanceTimersByTimeAsync(1000)

    const error = await settled
    expect(error).toMatchObject({ status: 503, data: { code: 'maintenance', retry_after: 30 } })
    expect(reported).not.toHaveBeenCalled()
  })

  it('never reports planned maintenance on a send either', async () => {
    const transport = vi.fn(() => Promise.resolve(maintenancePage()))
    const fetch = createFetch({ fetch: transport })
    vi.spyOn(console, 'error').mockImplementation(() => {})

    await expect(fetch('/forms', getOpnRequestsOptions('/forms', { method: 'POST', body: { a: 1 } })))
      .rejects.toMatchObject({ status: 503, data: { code: 'maintenance' } })
    expect(reported).not.toHaveBeenCalled()
  })

  // A re-seal's entitlement write freeze: Laravel refuses a billing write,
  // changing nothing (api/app/Service/Plans/EntitlementWritesFrozen.php).
  const billingUpdatingPage = () => new Response('{"code":"billing_updating","retry_after":120,"message":"Billing is being updated."}', {
    status: 503,
    headers: { 'Content-Type': 'application/json', 'Retry-After': '120' },
  })

  it('never reports a billing write refused while billing is being updated', async () => {
    const transport = vi.fn(() => Promise.resolve(billingUpdatingPage()))
    const fetch = createFetch({ fetch: transport })
    vi.spyOn(console, 'error').mockImplementation(() => {})

    await expect(fetch('/subscription/change-plan', getOpnRequestsOptions('/subscription/change-plan', { method: 'POST', body: { plan: 'pro' } })))
      .rejects.toMatchObject({ status: 503, data: { code: 'billing_updating', retry_after: 120 } })
    expect(transport).toHaveBeenCalledTimes(1)
    expect(reported).not.toHaveBeenCalled()
  })

  it('still reports a real outage on the same route', async () => {
    const transport = vi.fn(() => Promise.resolve(gatewayPage()))
    const fetch = createFetch({ fetch: transport })
    vi.spyOn(console, 'error').mockImplementation(() => {})

    await expect(fetch('/subscription/change-plan', getOpnRequestsOptions('/subscription/change-plan', { method: 'POST', body: { plan: 'pro' } })))
      .rejects.toMatchObject({ status: 503 })
    expect(reported).toHaveBeenCalledTimes(1)
  })
})
