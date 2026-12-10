import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { setResponseHeaders, sendRedirect } = vi.hoisted(() => ({
  setResponseHeaders: vi.fn(), sendRedirect: vi.fn(() => ''),
}))
vi.mock('h3', () => ({
  getRequestURL: event => new URL(event.url, 'https://formy.example'),
  setResponseHeaders, sendRedirect,
}))

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('defineEventHandler', handler => handler)
})
afterEach(() => vi.unstubAllGlobals())

describe('MCP private document headers', () => {
  it.each(['/settings/mcp', '/settings/mcp/consent', '/settings/mcp/consent/', '/settings/mcp/approvals/example'])('protects only the private MCP document family: %s', async url => {
    const { default: middleware } = await import('../../server/middleware/mcp-privacy.js')
    middleware({ url })
    expect(setResponseHeaders).toHaveBeenCalledWith({ url }, {
      'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
      'X-Frame-Options': 'DENY', 'Content-Security-Policy': "frame-ancestors 'none'",
    })

    expect(sendRedirect).not.toHaveBeenCalled()
  })

  it.each(['/Settings/MCP/Consent', '/%73ettings/mcp/consent'])('rejects route-rule aliases without inheriting a secret onto login: %s', async url => {
    const { default: middleware } = await import('../../server/middleware/mcp-privacy.js')
    middleware({ url })
    expect(sendRedirect).toHaveBeenCalledWith({ url }, '/settings/mcp/consent#', 302)
  })

  it.each(['/forms/public-form', '/login', '/home', '/settings/mcp-example'])('preserves unrelated pages and public form embedding: %s', async url => {
    const { default: middleware } = await import('../../server/middleware/mcp-privacy.js')
    middleware({ url })
    expect(setResponseHeaders).not.toHaveBeenCalled()
    expect(sendRedirect).not.toHaveBeenCalled()
  })
})

describe('MCP final render framing policy', () => {
  it.each(['/settings/mcp', '/settings/mcp/consent?request_id=fixture', '/Settings/MCP/Consent'])('never weakens frame denial through the embedding allowlist: %s', async url => {
    vi.stubGlobal('defineNitroPlugin', plugin => plugin)
    vi.stubGlobal('useRuntimeConfig', () => ({ allowedEmbedDomains: 'trusted.example', public: { env: 'local' } }))
    let render
    const { default: plugin } = await import('../../server/plugins/embeddable.js')
    plugin({ hooks: { hook: (_name, callback) => { render = callback } } })
    const response = { headers: { 'content-security-policy': "frame-ancestors 'self'" } }
    render(response, { event: { node: { req: { url, headers: { referer: 'https://trusted.example' } } } } })
    expect(response.headers['Content-Security-Policy']).toBe("frame-ancestors 'none'")
    expect(response.headers['X-Frame-Options']).toBe('DENY')
    expect(response.headers['content-security-policy']).toBeUndefined()
  })

  it('keeps public forms embeddable', async () => {
    vi.stubGlobal('defineNitroPlugin', plugin => plugin)
    vi.stubGlobal('useRuntimeConfig', () => ({ public: { env: 'production' } }))
    let render
    const { default: plugin } = await import('../../server/plugins/embeddable.js')
    plugin({ hooks: { hook: (_name, callback) => { render = callback } } })
    const response = { headers: { 'Content-Security-Policy': "frame-ancestors 'self'", 'X-Frame-Options': 'DENY' } }
    render(response, { event: { node: { req: { url: '/forms/public-form', headers: {} } } } })
    expect(response.headers['Content-Security-Policy']).toBe("object-src 'none'; base-uri 'self'")
    expect(response.headers['X-Frame-Options']).toBeUndefined()
  })

  it('denies other origins on an ordinary page in both headers', async () => {
    vi.stubGlobal('defineNitroPlugin', plugin => plugin)
    vi.stubGlobal('useRuntimeConfig', () => ({ public: { env: 'production' } }))
    let render
    const { default: plugin } = await import('../../server/plugins/embeddable.js')
    plugin({ hooks: { hook: (_name, callback) => { render = callback } } })
    const response = { headers: {} }
    render(response, { event: { node: { req: { url: '/login', headers: {} } } } })
    expect(response.headers['Content-Security-Policy']).toBe("frame-ancestors 'self'; object-src 'none'; base-uri 'self'")
    expect(response.headers['X-Frame-Options']).toBe('SAMEORIGIN')
  })

  it('leaves the legacy header off when an allowlisted site may frame the page', async () => {
    vi.stubGlobal('defineNitroPlugin', plugin => plugin)
    vi.stubGlobal('useRuntimeConfig', () => ({ allowedEmbedDomains: 'trusted.example', public: { env: 'production' } }))
    let render
    const { default: plugin } = await import('../../server/plugins/embeddable.js')
    plugin({ hooks: { hook: (_name, callback) => { render = callback } } })
    const response = { headers: {} }
    render(response, { event: { node: { req: { url: '/forms/x/edit', headers: { referer: 'https://trusted.example/page' } } } } })
    expect(response.headers['Content-Security-Policy']).toBe("frame-ancestors 'self' https://trusted.example; object-src 'none'; base-uri 'self'")
    expect(response.headers['X-Frame-Options']).toBeUndefined()
  })
})
