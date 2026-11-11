import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'
import { createEvent } from 'h3'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * The per-form manifest route, run as a handler with Nitro's auto-imports
 * stubbed as globals and a real h3 event, so headers and status are the ones
 * a browser would see.
 */

const SLUG = 'field-report-1a2b3c'

const FORM = {
  id: 7,
  slug: SLUG,
  title: 'דוח שטח - ארבל מערכות',
  language: 'he',
  layout_rtl: true,
  dark_mode: 'light',
  properties: [{ id: 'name', name: 'שם הטכנאי', type: 'text' }],
}

let handler
let fetchForm
let runtimeConfig

function request (path, { slug = SLUG, headers = {} } = {}) {
  const req = new IncomingMessage(new Socket())
  req.method = 'GET'
  req.url = path
  req.headers = { host: 'formy.co.il', ...headers }
  const res = new ServerResponse(req)
  const event = createEvent(req, res)
  event.context.params = { slug }
  return { event, res }
}

async function call (path, options = {}) {
  const { event, res } = request(path, options)
  const body = await handler(event)
  return { status: res.statusCode, header: name => res.getHeader(name), json: JSON.parse(body) }
}

function httpError (status) {
  return Object.assign(new Error(`HTTP ${status}`), { response: { status }, statusCode: status })
}

beforeEach(async () => {
  runtimeConfig = {
    privateApiBase: 'http://api.internal/api/',
    apiSecret: 'secret',
    public: { apiBase: '/api', appUrl: 'https://formy.co.il' },
  }
  fetchForm = vi.fn(async () => FORM)

  vi.stubGlobal('defineEventHandler', fn => fn)
  vi.stubGlobal('useRuntimeConfig', () => runtimeConfig)
  vi.stubGlobal('$fetch', (...args) => fetchForm(...args))
  vi.spyOn(console, 'error').mockImplementation(() => {})

  vi.resetModules()
  handler = (await import('../../server/routes/_manifest/forms/[slug].get.js')).default
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('per-form manifest route', () => {
  it('serves the form as a cacheable, unindexed web app manifest', async () => {
    const start = `/forms/${SLUG}?technician=${encodeURIComponent('דורון')}`
    const { status, header, json } = await call(`/_manifest/forms/${SLUG}?start=${encodeURIComponent(start)}`)

    expect(status).toBe(200)
    expect(header('content-type')).toBe('application/manifest+json; charset=utf-8')
    expect(header('cache-control')).toBe('public, max-age=300')
    expect(header('x-robots-tag')).toBe('noindex, nofollow')
    expect(json).toMatchObject({
      name: FORM.title,
      short_name: 'דוח שטח',
      scope: `/forms/${SLUG}`,
      display: 'standalone',
      lang: 'he',
      dir: 'rtl',
    })
    expect(new URLSearchParams(json.start_url.split('?')[1]).get('technician')).toBe('דורון')
    expect(json.id).toBe(json.start_url)
  })

  it('reads the form from the public API, server to server', async () => {
    await call(`/_manifest/forms/${SLUG}`)

    const [url, options] = fetchForm.mock.calls[0]
    expect(url).toBe(`http://api.internal/api/forms/${SLUG}`)
    expect(options.headers).toMatchObject({ accept: 'application/json', 'x-api-secret': 'secret' })
    expect(options.headers).not.toHaveProperty('x-custom-domain')
  })

  it('looks the form up within the custom domain it is served on', async () => {
    await call(`/_manifest/forms/${SLUG}`, { headers: { host: 'forms.arbel.example' } })

    expect(fetchForm.mock.calls[0][1].headers['x-custom-domain']).toBe('forms.arbel.example')
  })

  it("ignores Formy's own www host and loopback", async () => {
    await call(`/_manifest/forms/${SLUG}`, { headers: { host: 'www.formy.co.il' } })
    await call(`/_manifest/forms/${SLUG}`, { slug: 'second-form', headers: { host: 'localhost:3000' } })

    expect(fetchForm.mock.calls.every(([, options]) => !('x-custom-domain' in options.headers))).toBe(true)
  })

  it('refuses a start URL outside the form', async () => {
    const { json } = await call(`/_manifest/forms/${SLUG}?start=${encodeURIComponent('https://evil.example/')}`)

    expect(json.start_url).toBe(`/forms/${SLUG}`)
  })

  it('rejects a malformed slug without calling the API', async () => {
    const { status, header, json } = await call('/_manifest/forms/x', { slug: '../admin' })

    expect(status).toBe(404)
    expect(header('cache-control')).toBe('no-store')
    expect(json).toEqual({ error: 'form_not_found' })
    expect(fetchForm).not.toHaveBeenCalled()
  })

  it.each([404, 420])('treats an upstream %i (missing, draft, other domain) as not found, without the title', async (upstream) => {
    fetchForm.mockRejectedValueOnce(httpError(upstream))
    const { status, json } = await call(`/_manifest/forms/${SLUG}`)

    expect(status).toBe(404)
    expect(JSON.stringify(json)).not.toContain('דוח')
  })

  it('reports an API outage as temporary and never caches it', async () => {
    fetchForm.mockRejectedValueOnce(httpError(500))
    const failed = await call(`/_manifest/forms/${SLUG}`)

    expect(failed.status).toBe(503)
    expect(failed.header('cache-control')).toBe('no-store')
    expect(failed.header('retry-after')).toBe('30')

    const retried = await call(`/_manifest/forms/${SLUG}`)
    expect(retried.status).toBe(200)
    expect(fetchForm).toHaveBeenCalledTimes(2)
  })

  it('keeps a recently loaded form briefly, per form', async () => {
    await call(`/_manifest/forms/${SLUG}`)
    await call(`/_manifest/forms/${SLUG}?start=${encodeURIComponent(`/forms/${SLUG}?a=1`)}`)
    expect(fetchForm).toHaveBeenCalledTimes(1)

    await call('/_manifest/forms/another-form', { slug: 'another-form' })
    expect(fetchForm).toHaveBeenCalledTimes(2)
  })
})
