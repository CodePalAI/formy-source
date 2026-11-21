import { describe, expect, it, vi, afterEach } from 'vitest'
import { createEnvelope, makeOfflineTransport } from '@sentry/core'
import { makeBoundedShouldStore } from '../../lib/sentry/offlineTransport.js'

/**
 * The unit tests next door pin the shape of the bound. This one proves the
 * behaviour it exists for, by driving the *real* SDK offline transport.
 *
 * The SDK retries a queued envelope by putting it back on the **front** of the
 * queue (`store.unshift`) and backing off. An envelope that can never be sent
 * is therefore retried forever with everything else stuck behind it, and every
 * attempt fails a `fetch` — which is what makes the base transport record a
 * `network_error` client-outcome, and what eventually overflows the queue and
 * starts dropping genuine errors.
 */

const event = (id) => createEnvelope({}, [[{ type: 'event' }, { id }]])
const idOf = (envelope) => envelope[1][0][1].id

function createMemoryStore () {
  const queued = []
  return {
    queued,
    push: async (e) => { queued.push(e) },
    unshift: async (e) => { queued.unshift(e) },
    shift: async () => queued.shift(),
  }
}

/** A transport where nominated envelopes always fail at the network level. */
function createFlakyTransport (poisoned, failFirstAttempt = new Set()) {
  const delivered = []
  const attempted = new Map()
  let attempts = 0
  const factory = () => ({
    send: async (envelope) => {
      const id = idOf(envelope)
      attempts++
      const seen = (attempted.get(id) || 0) + 1
      attempted.set(id, seen)
      if (poisoned.has(id) || (failFirstAttempt.has(id) && seen === 1)) {
        throw new Error('Failed to fetch')
      }
      delivered.push(id)
      return {}
    },
    flush: async () => true,
  })
  return { factory, delivered, get attempts () { return attempts } }
}

async function drain (ms = 30 * 60_000) {
  // Step the clock so each backoff window elapses and its retry runs.
  for (let elapsed = 0; elapsed < ms; elapsed += 1_000) {
    await vi.advanceTimersByTimeAsync(1_000)
  }
}

describe('offline transport head-of-line blocking', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('drops a permanently failing envelope so the queue behind it drains', async () => {
    vi.useFakeTimers()

    const store = createMemoryStore()
    const inner = createFlakyTransport(new Set(['poison']), new Set(['healthy']))
    let transport
    transport = makeOfflineTransport(inner.factory)({
      url: 'https://example.test/_e',
      createStore: () => store,
      shouldStore: makeBoundedShouldStore(() => transport),
      recordDroppedEvent: () => {},
    })

    // Both fail their first send, so both are queued: the poisoned one at the
    // front, the recoverable one stuck behind it.
    await transport.send(event('poison'))
    await transport.send(event('healthy'))

    await drain()

    expect(inner.delivered).toContain('healthy')
    expect(store.queued).toHaveLength(0)
  })

  it('stops retrying instead of failing forever, which is what inflates network_error', async () => {
    vi.useFakeTimers()

    const store = createMemoryStore()
    const inner = createFlakyTransport(new Set(['poison']))
    let transport
    transport = makeOfflineTransport(inner.factory)({
      url: 'https://example.test/_e',
      createStore: () => store,
      shouldStore: makeBoundedShouldStore(() => transport),
      recordDroppedEvent: () => {},
    })

    await transport.send(event('poison'))
    await drain()
    const settled = inner.attempts

    // Once the bound is reached the envelope is gone, so no further attempt can
    // be made no matter how long the page lives.
    await drain()

    expect(inner.attempts).toBe(settled)
    expect(store.queued).toHaveLength(0)
    // Bounded: the SDK doubles from 5s, so this is single digits, not thousands.
    expect(settled).toBeLessThan(15)
  })

  it('blocks the queue without the bound, which is the defect being fixed', async () => {
    vi.useFakeTimers()

    const store = createMemoryStore()
    const inner = createFlakyTransport(new Set(['poison']), new Set(['healthy']))
    const transport = makeOfflineTransport(inner.factory)({
      url: 'https://example.test/_e',
      createStore: () => store,
      // The SDK's default: re-queue forever.
      shouldStore: () => true,
      recordDroppedEvent: () => {},
    })

    await transport.send(event('poison'))
    await transport.send(event('healthy'))

    await drain()

    // The healthy envelope never gets its turn, and the poisoned one is still
    // sitting at the front of the queue being retried.
    expect(inner.delivered).not.toContain('healthy')
    expect(store.queued.map(idOf)).toContain('poison')
  })
})
