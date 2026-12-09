import { existsSync, readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * Exercises the tunnel route itself, not just its parsing helpers.
 *
 * This endpoint is now the only way a browser error reaches Sentry, so a broken
 * one takes delivery from "bad" to zero. It also forwards unauthenticated
 * bodies to a third-party host, which makes the open-relay refusal below the
 * most important assertion in this file.
 *
 * Nitro's auto-imports are stubbed as globals so the handler can run without
 * standing up a server.
 */

const OURS = 'https://936e796b@o4504850980732928.ingest.us.sentry.io/4511443775193088'

function envelope (dsn = OURS) {
  return `${JSON.stringify({ event_id: 'abc', dsn })}\n${JSON.stringify({ type: 'event' })}\n{}`
}

/** Builds a fake event plus the response state the handler writes into. */
function fakeEvent () {
  return { __res: { status: undefined, headers: {} } }
}

let handler
let fetchRaw
let runtimeConfig
let rawBody

beforeEach(async () => {
  runtimeConfig = { public: { SENTRY_DSN_PUBLIC: OURS } }
  rawBody = envelope()

  fetchRaw = vi.fn(async () => ({
    status: 200,
    headers: { get: () => null },
    _data: { id: 'ok' },
  }))

  vi.stubGlobal('defineEventHandler', (fn) => fn)
  vi.stubGlobal('useRuntimeConfig', () => runtimeConfig)
  vi.stubGlobal('readRawBody', async () => rawBody)
  vi.stubGlobal('setResponseStatus', (event, status) => { event.__res.status = status })
  vi.stubGlobal('setResponseHeader', (event, k, v) => { event.__res.headers[k] = v })
  vi.stubGlobal('$fetch', { raw: (...args) => fetchRaw(...args) })

  vi.resetModules()
  handler = (await import('../../server/routes/_e.post.js')).default
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('sentry tunnel route', () => {
  it('forwards a valid envelope to the project ingest endpoint', async () => {
    const event = fakeEvent()
    await handler(event)

    expect(fetchRaw).toHaveBeenCalledTimes(1)
    const [url, opts] = fetchRaw.mock.calls[0]

    expect(url).toBe('https://o4504850980732928.ingest.us.sentry.io/api/4511443775193088/envelope/')
    expect(opts.method).toBe('POST')
    expect(opts.body).toBe(rawBody)
    expect(opts.headers['content-type']).toBe('application/x-sentry-envelope')
    expect(event.__res.status).toBe(200)
  })

  /**
   * Sentry would read a forwarded address as the visitor's IP. Browser events
   * carry none (see lib/sentry/noIpAddress.js) and the tunnel must not add one
   * back: it forwards the body and its content type, nothing from the request.
   */
  it('forwards no visitor address from the incoming request', async () => {
    const event = {
      ...fakeEvent(),
      node: { req: { headers: {
        'x-forwarded-for': '203.0.113.7, 10.0.0.1',
        'x-real-ip': '203.0.113.7',
        forwarded: 'for=203.0.113.7',
        'cf-connecting-ip': '203.0.113.7',
      } } },
    }
    await handler(event)

    const [, opts] = fetchRaw.mock.calls[0]
    expect(opts.headers).toEqual({ 'content-type': 'application/x-sentry-envelope' })
    expect(JSON.stringify(opts)).not.toContain('203.0.113.7')
  })

  /**
   * The whole point of validating the DSN. Without it our domain will POST
   * whatever it is handed to whatever host the caller names.
   */
  it('refuses to relay an envelope aimed at another host', async () => {
    rawBody = envelope('https://936e796b@evil.example/4511443775193088')

    const event = fakeEvent()
    await handler(event)

    expect(fetchRaw).not.toHaveBeenCalled()
    expect(event.__res.status).toBe(400)
  })

  it('refuses an envelope with no dsn at all', async () => {
    rawBody = `${JSON.stringify({ event_id: 'abc' })}\n{}`

    const event = fakeEvent()
    await handler(event)

    expect(fetchRaw).not.toHaveBeenCalled()
    expect(event.__res.status).toBe(400)
  })

  it('rejects an oversized body without forwarding it', async () => {
    rawBody = `${JSON.stringify({ dsn: OURS })}\n${'x'.repeat(1_000_001)}`

    const event = fakeEvent()
    await handler(event)

    expect(fetchRaw).not.toHaveBeenCalled()
    expect(event.__res.status).toBe(413)
  })

  /**
   * Off-production there is no DSN. A 4xx would make the SDK treat the event as
   * a delivery failure and retry it forever against an endpoint that will never
   * accept anything.
   */
  it('accepts and drops when reporting is disabled for the environment', async () => {
    runtimeConfig = { public: { SENTRY_DSN_PUBLIC: '' } }

    const event = fakeEvent()
    await handler(event)

    expect(fetchRaw).not.toHaveBeenCalled()
    expect(event.__res.status).toBe(204)
  })

  /**
   * `normalizeDsn` treats a whitespace-only value as absent, so the SDK is off.
   * The tunnel has to agree, or it stays open forwarding to a DSN nothing sends.
   */
  it('treats a whitespace-only dsn as disabled, exactly as the SDK does', async () => {
    runtimeConfig = { public: { SENTRY_DSN_PUBLIC: '   ' } }

    const event = fakeEvent()
    await handler(event)

    expect(fetchRaw).not.toHaveBeenCalled()
    expect(event.__res.status).toBe(204)
  })

  it('rejects an empty body as malformed rather than oversized', async () => {
    rawBody = ''

    const event = fakeEvent()
    await handler(event)

    expect(fetchRaw).not.toHaveBeenCalled()
    expect(event.__res.status).toBe(400)
  })

  it('passes rate-limit headers back so the SDK can back off', async () => {
    fetchRaw.mockResolvedValueOnce({
      status: 429,
      headers: { get: (k) => ({ 'x-sentry-rate-limits': '60::organization', 'retry-after': '30' }[k] ?? null) },
      _data: null,
    })

    const event = fakeEvent()
    await handler(event)

    expect(event.__res.status).toBe(429)
    expect(event.__res.headers['x-sentry-rate-limits']).toBe('60::organization')
    expect(event.__res.headers['retry-after']).toBe('30')
  })

  it('reports a gateway failure when Sentry is unreachable', async () => {
    fetchRaw.mockRejectedValueOnce(new Error('ECONNREFUSED'))

    const event = fakeEvent()
    await handler(event)

    expect(event.__res.status).toBe(502)
  })

  /**
   * The SDK flushes on `pagehide`, so a closed tab or a container drained mid
   * deploy routinely cuts the upload short. Node rejects the body read, Nitro
   * calls that an unhandled route error, and the tunnel starts filing issues
   * into the project it exists to feed. There is nothing to act on and nothing
   * to forward — the client already counted the send as failed.
   */
  it('swallows a client disconnect instead of filing it as a route error', async () => {
    const aborted = new Error('aborted')
    vi.stubGlobal('readRawBody', async () => { throw aborted })

    const event = fakeEvent()
    await expect(handler(event)).resolves.toBeNull()

    expect(event.__res.status).toBe(204)
    expect(fetchRaw).not.toHaveBeenCalled()
  })

  it('treats a reset socket as a client disconnect', async () => {
    const reset = Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' })
    vi.stubGlobal('readRawBody', async () => { throw reset })

    const event = fakeEvent()
    await handler(event)

    expect(event.__res.status).toBe(204)
  })

  it('treats an already-destroyed request as a client disconnect', async () => {
    vi.stubGlobal('readRawBody', async () => { throw new Error('read ETIMEDOUT') })

    const event = fakeEvent()
    event.node = { req: { destroyed: true, complete: false } }
    await handler(event)

    expect(event.__res.status).toBe(204)
  })

  /**
   * The guard has to stay narrow: a genuine fault in the body read is a bug we
   * need reported, not a disconnect to hide.
   */
  it('still surfaces a body-read failure that is not a disconnect', async () => {
    const boom = new Error('out of memory')
    vi.stubGlobal('readRawBody', async () => { throw boom })

    const event = fakeEvent()
    await expect(handler(event)).rejects.toThrow('out of memory')
  })
})

/**
 * Where the route lives is as load-bearing as what it does.
 *
 * The ALB forwards a fixed set of prefixes to the Laravel target group, and the
 * Nuxt client is only the *default* action. A Nitro route under one of those
 * prefixes is unreachable from a browser: it resolves to an unknown Laravel
 * route and 404s. `server/api/feature-flags.get.js` is already server-only for
 * this reason.
 *
 * The tunnel is the sole delivery path for browser errors, so putting it under
 * `/api/` does not degrade reporting — it ends it, silently, exactly like the
 * blocked origin it was written to fix. These read the real terraform and the
 * real client config rather than restating them.
 */
describe('sentry tunnel address', () => {
  const repoRoot = new URL('../../../', import.meta.url)

  function read (relativePath) {
    return readFileSync(new URL(relativePath, repoRoot), 'utf8')
  }

  /** The `tunnel` the browser SDK is actually configured with. */
  function configuredTunnelPath () {
    const config = read('client/sentry.client.config.ts')
    const match = config.match(/tunnel:\s*'([^']+)'/)

    expect(match, 'sentry.client.config.ts no longer sets a `tunnel`').not.toBeNull()

    return match[1]
  }

  /** Every path prefix the ALB hands to Laravel instead of Nuxt. */
  function edgeRoutedPrefixes () {
    const alb = read('infra/terraform/alb.tf')

    return [...alb.matchAll(/"(\/[^"*]*)\*"/g)]
      .map((m) => m[1])
      .filter((prefix) => prefix !== '/')
  }

  it('points at a path the browser can actually reach', () => {
    const tunnel = configuredTunnelPath()
    const prefixes = edgeRoutedPrefixes()

    // Guards the guard: if the parse stops finding rules this test would pass
    // vacuously while the thing it protects is broken.
    expect(prefixes.length).toBeGreaterThan(3)
    expect(prefixes).toContain('/api/')

    for (const prefix of prefixes) {
      expect(tunnel.startsWith(prefix)).toBe(
        false,
        `The Sentry tunnel is configured at "${tunnel}", which the ALB forwards to Laravel via "${prefix}*". Browser errors would 404 and never reach Sentry.`
      )
    }
  })

  it('is served by a nitro route file at exactly that path', () => {
    const tunnel = configuredTunnelPath()

    // `server/routes/_e.post.js` serves `/_e`. Nitro derives the URL from the
    // filename, so a rename that misses the config silently breaks delivery.
    expect(existsSync(new URL(`client/server/routes${tunnel}.post.js`, repoRoot))).toBe(
      true,
      `No Nitro route file backs the configured tunnel path "${tunnel}".`
    )
  })

  it('avoids the names ad blockers already filter on', () => {
    const tunnel = configuredTunnelPath().toLowerCase()

    // The whole point of the tunnel is to stop being blocked; naming it after
    // the thing that is blocked hands the problem straight back.
    for (const blocked of ['sentry', 'monitoring', 'tunnel', 'analytics', 'telemetry', 'track', 'collect']) {
      expect(tunnel).not.toContain(blocked)
    }
  })
})
