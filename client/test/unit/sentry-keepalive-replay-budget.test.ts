import { describe, expect, it } from 'vitest'
import { makeKeepaliveSafeFetchTransport } from '../../lib/sentry/keepaliveTransport.js'

/**
 * The keepalive budget must only be charged for requests that actually use
 * keepalive.
 *
 * Per the fetch spec, the 64 KiB quota applies solely to requests sent with
 * `keepalive: true`. A `keepalive: false` request draws on it not at all. But
 * the transport charged `pendingBodySize` *before* deciding, so a large body
 * that was correctly sent without keepalive still held the budget above the
 * threshold for its entire upload — stripping protection from every small
 * envelope sent beside it.
 *
 * That is not a corner case here. `SENTRY_ERROR_REPLAY_SAMPLE_RATE` is `1.0`, so
 * every browser error flushes a replay segment, and replays flush on `pagehide`
 * — exactly when the error is sent and exactly when an unprotected request gets
 * cancelled by the navigation. Transactions are sent mid-session, never beside a
 * replay flush, which is why production showed transactions arriving while
 * errors and sessions were lost wholesale.
 *
 * Sizes below are the real ones measured from production traffic.
 */

const REAL_ERROR_BYTES = 4_107
const REAL_REPLAY_BYTES = 369_746

function envelope (bytes = 32) {
  return [{}, [[{ type: 'event' }, { message: 'x'.repeat(Math.max(bytes, 1)) }]]]
}

/** A transport whose requests do not settle until the returned gate is opened. */
function gatedTransport () {
  const attempts = []
  let release
  const gate = new Promise((resolve) => { release = resolve })

  const transport = makeKeepaliveSafeFetchTransport(
    { url: 'https://ingest.example/1/envelope/', recordDroppedEvent: () => {} },
    (url, opts) => {
      attempts.push({ keepalive: opts.keepalive, size: opts.body.length })
      return gate.then(() => ({ status: 200, headers: { get: () => null } }))
    },
  )

  return { attempts, transport, release: () => release() }
}

describe('sentry keepalive budget vs replay segments', () => {
  it('keeps keepalive on an error sent while a replay segment is uploading', async () => {
    const { attempts, transport, release } = gatedTransport()

    // The replay flushes first, as it does on pagehide, and is still in flight.
    const replay = transport.send(envelope(REAL_REPLAY_BYTES))
    const error = transport.send(envelope(REAL_ERROR_BYTES))

    expect(attempts).toHaveLength(2)
    // Correct: far too large for the browser's keepalive quota.
    expect(attempts[0].keepalive).toBe(false)
    // The error is small and must stay protected, or the navigation kills it.
    expect(attempts[1].keepalive).toBe(true)

    release()
    await Promise.all([replay, error])
  })

  it('still refuses keepalive once genuine keepalive traffic fills the quota', async () => {
    const { attempts, transport, release } = gatedTransport()

    // Both of these are small enough to use keepalive, so both are charged;
    // together they exceed the 60 KB threshold.
    const first = transport.send(envelope(40_000))
    const second = transport.send(envelope(30_000))

    expect(attempts[0].keepalive).toBe(true)
    expect(attempts[1].keepalive).toBe(false)

    release()
    await Promise.all([first, second])
  })

  it('never lets concurrent keepalive requests exceed the quota', async () => {
    const { attempts, transport, release } = gatedTransport()

    const inFlight = Array.from({ length: 12 }, () => transport.send(envelope(9_000)))

    const charged = attempts.filter((a) => a.keepalive).reduce((sum, a) => sum + a.size, 0)
    expect(charged).toBeLessThanOrEqual(60_000)

    release()
    await Promise.all(inFlight)
  })

  it('releases the budget once a request settles', async () => {
    const { attempts, transport, release } = gatedTransport()

    const first = transport.send(envelope(50_000))
    expect(attempts[0].keepalive).toBe(true)

    release()
    await first

    // With the budget released, a second large-ish envelope is protected again.
    await transport.send(envelope(50_000))
    expect(attempts[1].keepalive).toBe(true)
  })

  it('leaks nothing when a non-keepalive upload finishes', async () => {
    const { attempts, transport, release } = gatedTransport()

    const replay = transport.send(envelope(REAL_REPLAY_BYTES))
    release()
    await replay

    // If the oversized body had been charged and then released asymmetrically,
    // the counter would drift and later envelopes would lose keepalive.
    await transport.send(envelope(REAL_ERROR_BYTES))
    expect(attempts[1].keepalive).toBe(true)
  })
})
