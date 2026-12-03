import { createServer, type Server } from 'node:http'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createApp, defineEventHandler, handleCacheHeaders, toNodeListener, type H3Event } from 'h3'

const etag = 'W/"current-article"'
const modified = 'Mon, 14 Sep 2026 15:00:00 GMT'
const body = '<article>Current article and indexing directives</article>'
let server: Server
let origin: string
let normalizeRequest: (event: H3Event) => void

beforeAll(async () => {
  vi.stubGlobal('defineNitroPlugin', (plugin: (app: {
    hooks: { hook: (name: string, callback: (event: H3Event) => void) => void }
  }) => void) => {
    plugin({
      hooks: {
        hook(name, callback) {
          expect(name).toBe('request')
          normalizeRequest = callback
        },
      },
    })
  })
  await import('../../server/plugins/conditional-requests.js')

  const app = createApp()
  app.use(defineEventHandler((event) => {
    normalizeRequest(event)
    if (event.method === 'POST') {
      return { modifiedSince: event.node.req.headers['if-modified-since'] }
    }
    // Nitro's SWR handler uses this exact H3 conditional-response implementation.
    if (handleCacheHeaders(event, { etag, modifiedTime: new Date(modified), maxAge: 3600 })) return
    return body
  }))
  server = createServer(toNodeListener(app))
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Expected an ephemeral TCP listener')
  origin = `http://127.0.0.1:${address.port}`
})

afterAll(async () => {
  if (server) {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
  }
  vi.unstubAllGlobals()
})

describe('conditional request validator precedence', () => {
  it.each(['GET', 'HEAD'])('%s returns the changed representation despite a matching date', async (method) => {
    const response = await fetch(origin, {
      method,
      headers: { 'If-None-Match': 'W/"older-article"', 'If-Modified-Since': modified },
    })
    expect(response.status).toBe(200)
    expect(response.headers.get('etag')).toBe(etag)
    expect(await response.text()).toBe(method === 'HEAD' ? '' : body)
  })

  it('also ignores a future date when the ETag differs', async () => {
    const response = await fetch(origin, {
      headers: { 'If-None-Match': '"older-article"', 'If-Modified-Since': 'Mon, 01 Jan 2035 00:00:00 GMT' },
    })
    expect(response.status).toBe(200)
    expect(await response.text()).toBe(body)
  })

  it.each(['GET', 'HEAD'])('%s preserves 304 for a matching ETag with an older date', async (method) => {
    const response = await fetch(origin, {
      method,
      headers: { 'If-None-Match': etag, 'If-Modified-Since': 'Sun, 13 Sep 2026 00:00:00 GMT' },
    })
    expect(response.status).toBe(304)
    expect(await response.text()).toBe('')
  })

  it.each([
    [modified, 304],
    ['Sun, 13 Sep 2026 00:00:00 GMT', 200],
  ])('preserves date-only revalidation for %s', async (date, expectedStatus) => {
    const response = await fetch(origin, { headers: { 'If-Modified-Since': date } })
    expect(response.status).toBe(expectedStatus)
    await response.text()
  })

  it('leaves unconditional requests and response validators intact', async () => {
    const response = await fetch(origin)
    expect(response.status).toBe(200)
    expect(response.headers.get('etag')).toBe(etag)
    expect(response.headers.get('last-modified')).toBe(modified)
    expect(await response.text()).toBe(body)
  })

  it('does not rewrite conditional write requests', async () => {
    const response = await fetch(origin, {
      method: 'POST',
      headers: { 'If-None-Match': etag, 'If-Modified-Since': modified },
    })
    expect(await response.json()).toEqual({ modifiedSince: modified })
  })
})
