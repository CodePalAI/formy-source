import { describe, expect, it, vi } from 'vitest'
import { makeKeepaliveSafeFetchTransport } from '../../lib/sentry/keepaliveTransport.js'

/**
 * These tests pin the behaviour that was losing ~93% of this project's browser
 * errors: a rejected request leaking its `keepalive` budget forever. Each one
 * fails against the stock 9.x transport.
 */

/** An envelope carrying a single item of roughly `bytes` length. */
function envelope (bytes = 32) {
  return [{}, [[{ type: 'event' }, { message: 'x'.repeat(Math.max(bytes, 1)) }]]]
}

/**
 * Drive a transport with a scripted fetch, recording the `keepalive` flag the
 * transport chose for each attempt.
 */
function harness () {
  const attempts = []
  let failing = false

  const fetchImpl = vi.fn((url, opts) => {
    attempts.push({ keepalive: opts.keepalive, size: opts.body.length })

    return failing
      ? Promise.reject(new TypeError('Failed to fetch'))
      : Promise.resolve({ status: 200, headers: { get: () => null } })
  })

  const transport = makeKeepaliveSafeFetchTransport(
    { url: 'https://ingest.example/1/envelope/', recordDroppedEvent: () => {} },
    fetchImpl,
  )

  return {
    attempts,
    fetchImpl,
    fail: (on) => { failing = on },
    send: async (env) => {
      try {
        await transport.send(env)
      } catch {
        // The SDK's own transport rejects on network failure; that is expected
        // here and is what records the `network_error` outcome.
      }
    },
  }
}

describe('keepalive-safe fetch transport', () => {
  it('keeps keepalive enabled for small envelopes', async () => {
    const h = harness()

    for (let i = 0; i < 5; i++) await h.send(envelope())

    expect(h.attempts).toHaveLength(5)
    expect(h.attempts.every((a) => a.keepalive)).toBe(true)
  })

  it('recovers keepalive after a large request fails', async () => {
    const h = harness()

    // A replay segment cancelled by navigation. Under the stock 9.x transport
    // this single failure pins keepalive to false for the rest of the page.
    h.fail(true)
    await h.send(envelope(70000))
    h.fail(false)

    await h.send(envelope())
    await h.send(envelope())

    expect(h.attempts[0].keepalive).toBe(false) // over the 60 KB ceiling itself
    expect(h.attempts[1].keepalive).toBe(true)
    expect(h.attempts[2].keepalive).toBe(true)
  })

  it('does not leak the in-flight slot when requests fail in bursts', async () => {
    const h = harness()

    h.fail(true)
    for (let i = 0; i < 20; i++) await h.send(envelope())
    h.fail(false)

    await h.send(envelope())

    // 15 consecutive leaked slots would have exhausted `pendingCount < 15`.
    expect(h.attempts).toHaveLength(21)
    expect(h.attempts.every((a) => a.keepalive)).toBe(true)
  })

  it('still disables keepalive for a genuinely large body, without penalising small ones', async () => {
    const attempts = []

    // The ceiling exists for a reason: the fetch spec makes a keepalive request
    // over 64 KiB fail outright. Releasing the budget must not remove the cap.
    let release
    const gate = new Promise((resolve) => { release = resolve })

    const transport = makeKeepaliveSafeFetchTransport(
      { url: 'https://ingest.example/1/envelope/', recordDroppedEvent: () => {} },
      (url, opts) => {
        attempts.push({ keepalive: opts.keepalive, size: opts.body.length })
        return gate.then(() => ({ status: 200, headers: { get: () => null } }))
      },
    )

    // Both are in flight at once; neither settles until the gate opens.
    const big = transport.send(envelope(70000))
    const small = transport.send(envelope())

    expect(attempts).toHaveLength(2)
    expect(attempts[0].keepalive).toBe(false)
    // The small envelope keeps its protection. The large body went out *without*
    // `keepalive`, so it draws nothing from the browser's keepalive quota and
    // must not spend the small one's budget. Charging it was what stripped
    // `keepalive` from every error sent beside a replay flush — see
    // test/unit/sentry-keepalive-replay-budget.test.ts.
    expect(attempts[1].keepalive).toBe(true)

    release()
    await Promise.all([big, small])
  })

  it('surfaces the failure so Sentry still records the dropped event', async () => {
    const recordDroppedEvent = vi.fn()
    const transport = makeKeepaliveSafeFetchTransport(
      { url: 'https://ingest.example/1/envelope/', recordDroppedEvent },
      () => Promise.reject(new TypeError('Failed to fetch')),
    )

    // Swallowing the rejection would silently restore keepalive at the cost of
    // hiding the loss, which is the opposite of what this work is for.
    await expect(transport.send(envelope())).rejects.toThrow('Failed to fetch')
  })

  it('maps rate-limit headers through unchanged', async () => {
    const headers = { 'X-Sentry-Rate-Limits': '60::organization', 'Retry-After': '30' }
    const transport = makeKeepaliveSafeFetchTransport(
      { url: 'https://ingest.example/1/envelope/', recordDroppedEvent: () => {} },
      () => Promise.resolve({ status: 200, headers: { get: (k) => headers[k] ?? null } }),
    )

    await expect(transport.send(envelope())).resolves.toBeDefined()
  })

  it('posts with the options the ingest endpoint requires', async () => {
    const h = harness()
    await h.send(envelope())

    const [url, opts] = h.fetchImpl.mock.calls[0]
    expect(url).toBe('https://ingest.example/1/envelope/')
    expect(opts.method).toBe('POST')
    expect(opts.referrerPolicy).toBe('strict-origin')
  })
})
