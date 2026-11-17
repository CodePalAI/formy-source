import { afterEach, describe, expect, it, vi } from 'vitest'
import { createAuditFetch } from '../../scripts/seo/audit-transport.mjs'

const expectedOrigin = 'https://formy.co.il'
const fetchOrigin = 'http://127.0.0.1:35435'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('SEO audit request transport', () => {
  it('checks production URLs and headers through a local renderer without contacting production', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response('ok'))
    vi.stubGlobal('fetch', fetch)
    const auditFetch = createAuditFetch({ expectedOrigin, fetchOrigin, requestHost: 'formy.co.il' })
    const signal = AbortSignal.timeout(1000)
    await auditFetch(`${expectedOrigin}/pricing/?ref=audit`, {
      signal,
      headers: { 'User-Agent': 'SEO test' },
    })
    const [url, init] = fetch.mock.calls[0]
    expect(url).toBe(`${fetchOrigin}/pricing/?ref=audit`)
    expect(init.signal).toBe(signal)
    expect(init.redirect).toBe('manual')
    expect(init.headers.get('host')).toBe('formy.co.il')
    expect(init.headers.get('x-forwarded-host')).toBe('formy.co.il')
    expect(init.headers.get('x-forwarded-proto')).toBe('https')
    expect(init.headers.get('user-agent')).toBe('SEO test')
  })

  it('does not override the host unless explicitly requested', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response('ok'))
    vi.stubGlobal('fetch', fetch)
    await createAuditFetch({ expectedOrigin })(`${expectedOrigin}/robots.txt`)
    expect(fetch.mock.calls[0][0]).toBe(`${expectedOrigin}/robots.txt`)
    expect(fetch.mock.calls[0][1].headers.has('host')).toBe(false)
  })

  it('keeps double-slash paths on the configured transport instead of interpreting them as a host', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response('not found'))
    vi.stubGlobal('fetch', fetch)
    await createAuditFetch({ expectedOrigin, fetchOrigin })(`${expectedOrigin}//foreign.invalid/path`)
    expect(fetch.mock.calls[0][0]).toBe(`${fetchOrigin}//foreign.invalid/path`)
  })

  it('paces concurrent requests when auditing an uncached rate-limited API-backed site', async () => {
    vi.useFakeTimers()
    const fetch = vi.fn().mockResolvedValue(new Response('ok'))
    vi.stubGlobal('fetch', fetch)
    const auditFetch = createAuditFetch({ expectedOrigin, delayMs: 1500 })
    const requests = [
      auditFetch(`${expectedOrigin}/templates`),
      auditFetch(`${expectedOrigin}/pricing`),
      auditFetch(`${expectedOrigin}/integrations`),
    ]
    expect(fetch).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1500)
    expect(fetch).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1500)
    await Promise.all(requests)
    expect(fetch).toHaveBeenCalledTimes(3)
  })

  it.each([-1, Number.NaN, Infinity, 'invalid'])('rejects an invalid request delay: %s', (delayMs) => {
    expect(() => createAuditFetch({ expectedOrigin, delayMs })).toThrow('request delay')
  })

  it.each([
    ['https://foreign.invalid/sitemap.xml', {}],
    ['https://user:password@formy.co.il/sitemap.xml', {}],
    [`${expectedOrigin}/pricing`, { method: 'POST' }],
  ])('refuses unsafe audit requests without making a network call: %s', async (url, init) => {
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    await expect(createAuditFetch({ expectedOrigin, fetchOrigin })(url, init)).rejects.toThrow('SEO audit refused')
    expect(fetch).not.toHaveBeenCalled()
  })
})
