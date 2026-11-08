import { beforeAll, describe, expect, it } from 'vitest'
import { brotliDecompressSync } from 'node:zlib'

type Hook = (...args: any[]) => any

const hooks: Record<string, Hook[]> = {}

function makeEvent({
  headers = { 'accept-encoding': 'gzip, deflate, br' },
  path = '/',
  cache = undefined as unknown,
}: { headers?: Record<string, string>; path?: string; cache?: unknown } = {}) {
  const resHeaders: Record<string, string> = {}
  return {
    path,
    context: cache ? { cache } : {},
    node: {
      req: { headers },
      res: {
        setHeader: (name: string, value: string) => {
          resHeaders[name.toLowerCase()] = value
        },
        getHeader: (name: string) => resHeaders[name.toLowerCase()],
      },
    },
    _resHeaders: resHeaders,
  }
}

// A body big enough to clear MIN_COMPRESS_BYTES, containing Hebrew so that a
// bad UTF-8 round trip is detectable.
const HTML = `<!DOCTYPE html><html dir="rtl" lang="he"><body>${'שלום עולם — לוח בקרה '.repeat(200)}</body></html>`

async function runRenderResponse(response: any, event: any) {
  for (const hook of hooks['render:response'] || []) await hook(response, { event })
}

describe('ssr-compression nitro plugin', () => {
  beforeAll(async () => {
    // The plugin is a Nitro module: `defineNitroPlugin` is an auto-import that
    // does not exist under vitest, so provide it and capture the hooks.
    ;(globalThis as any).defineNitroPlugin = (fn: (app: any) => void) => {
      fn({
        hooks: {
          hook: (name: string, cb: Hook) => {
            hooks[name] = hooks[name] || []
            hooks[name].push(cb)
          },
        },
      })
      return fn
    }
    await import('../../server/plugins/01.ssr-compression.js')
  })

  it('compresses a normal SSR HTML response', async () => {
    const response: any = { body: HTML, headers: { 'content-type': 'text/html; charset=utf-8' } }
    const event = makeEvent()

    await runRenderResponse(response, event)

    expect(Buffer.isBuffer(response.body)).toBe(true)
    expect(response.headers['Content-Encoding'] ?? response.headers['content-encoding']).toBe('br')
    expect(brotliDecompressSync(response.body).toString('utf8')).toBe(HTML)
  })

  // Regression: Nuxt's error handler re-renders the page internally via
  // `localFetch('/__nuxt_error', { headers: { ...reqHeaders, 'x-nuxt-error': 'true' } })`
  // and reads it back with `await res.text()`. Compressing that inner render
  // makes `res.text()` decode brotli bytes as UTF-8 (every non-ASCII byte
  // becomes U+FFFD) while `Content-Encoding: br` is copied to the outer
  // response, so browsers fail the document with ERR_CONTENT_DECODING_FAILED
  // and show a blank page for every 403/404/500.
  it('does not compress the internal Nuxt error render (x-nuxt-error header)', async () => {
    const response: any = { body: HTML, headers: { 'content-type': 'text/html; charset=utf-8' } }
    const event = makeEvent({
      headers: { 'accept-encoding': 'gzip, deflate, br', 'x-nuxt-error': 'true' },
      path: '/__nuxt_error?url=/admin&statusCode=403',
    })

    await runRenderResponse(response, event)

    expect(response.body).toBe(HTML)
    expect(response.headers['Content-Encoding']).toBeUndefined()
    expect(response.headers['content-encoding']).toBeUndefined()
    expect(event._resHeaders['content-encoding']).toBeUndefined()
  })

  it('does not compress the internal Nuxt error render (path fallback)', async () => {
    const response: any = { body: HTML, headers: { 'content-type': 'text/html; charset=utf-8' } }
    const event = makeEvent({ path: '/__nuxt_error?url=/admin&statusCode=403' })

    await runRenderResponse(response, event)

    expect(response.body).toBe(HTML)
    expect(event._resHeaders['content-encoding']).toBeUndefined()
  })

  it('survives a text() round trip on the error path with non-ASCII intact', async () => {
    const response: any = { body: HTML, headers: { 'content-type': 'text/html; charset=utf-8' } }
    const event = makeEvent({
      headers: { 'accept-encoding': 'br', 'x-nuxt-error': 'true' },
      path: '/__nuxt_error',
    })

    await runRenderResponse(response, event)

    // This mirrors `const html = await res.text()` in Nuxt's error handler.
    const roundTripped = Buffer.from(response.body as any).toString('utf8')
    expect(roundTripped).toContain('שלום עולם')
    expect(roundTripped).not.toContain('\uFFFD')
  })

  it('skips route-rule cached renders so the cache is not encoding-poisoned', async () => {
    const response: any = { body: HTML, headers: { 'content-type': 'text/html; charset=utf-8' } }
    const event = makeEvent({ cache: { options: {} } })

    await runRenderResponse(response, event)

    expect(response.body).toBe(HTML)
  })

  it('skips non-compressible content types and tiny bodies', async () => {
    const image: any = { body: Buffer.alloc(4096, 1), headers: { 'content-type': 'image/png' } }
    await runRenderResponse(image, makeEvent())
    expect(image.headers['Content-Encoding']).toBeUndefined()

    const tiny: any = { body: '<p>hi</p>', headers: { 'content-type': 'text/html' } }
    await runRenderResponse(tiny, makeEvent())
    expect(tiny.body).toBe('<p>hi</p>')
  })
})
