import { makeBrowserOfflineTransport } from '@sentry/vue'
import { makeKeepaliveSafeFetchTransport } from './keepaliveTransport.js'

/**
 * The browser transport, with failed envelopes persisted and retried instead of
 * dropped.
 *
 * ## Why
 *
 * `makeKeepaliveSafeFetchTransport` fixed the case where the SDK stopped
 * *asking* for `keepalive`, and the `/_e` tunnel fixed the case where the
 * request never left the browser because `ingest.us.sentry.io` is on ad-blocker
 * lists. Neither can help an envelope whose request genuinely fails:
 *
 *   - `/_e` is served by the Nuxt server itself, so every production deploy
 *     rolls the containers behind it and briefly refuses connections;
 *   - an event raised during a navigation is still cancelled once the payload
 *     exceeds the `keepalive` budget, which a replay segment does on its own;
 *   - mobile clients drop off the network mid-send.
 *
 * In all three the event is discarded client-side as `network_error`, which is
 * still the single largest bucket in the outcome report — far larger than the
 * number of errors actually accepted. Those are real user-facing errors we are
 * paying to collect and never see.
 *
 * ## What this changes
 *
 * `makeBrowserOfflineTransport` wraps a transport factory: on a send failure it
 * queues the envelope in IndexedDB and drains the queue on a later page load,
 * one envelope at a time, so a burst cannot stampede on reconnect. The wrapped
 * transport is our keepalive-safe one, so the existing fix still applies to the
 * first attempt and to every retry.
 *
 * `flushAtStartup` is deliberately left at its default (false): draining begins
 * after the SDK is up rather than competing with the page's own first paint.
 *
 * Safe where IndexedDB is not: the SDK wraps every store operation in a
 * try/catch that swallows failures, so a browser that blocks IndexedDB (private
 * mode, some in-app webviews -- which this app already has to handle, see
 * injectedBrowserBridge.js) degrades to today's behaviour of dropping the
 * event, rather than breaking the transport.
 */

/**
 * Envelopes to keep. The default is 30; the bursts worth surviving here are
 * deploy windows, where a single tab can generate more than that.
 *
 * Note the SDK drops *new* envelopes once the queue is full rather than
 * evicting the oldest, so this cap is the number of events we can afford to
 * lose the tail of, not a rolling window. 100 envelopes of bounded IndexedDB is
 * a cheap trade against the current loss rate.
 */
export const MAX_QUEUE_SIZE = 100

/**
 * How long an envelope may keep failing before we stop re-queueing it.
 *
 * ## The defect this bounds
 *
 * The SDK retries a queued envelope by taking it off the front of the queue,
 * sending it, and on failure putting it back **on the front** again:
 *
 *     if (isRetry) { await store.unshift(envelope) } else { await store.push(envelope) }
 *     flushWithBackOff()
 *
 * So an envelope that can never be delivered is retried forever and every other
 * queued envelope sits behind it — classic head-of-line blocking. Two things
 * follow, and production shows both:
 *
 *   - Each attempt fails a `fetch`, and a failed `fetch` is what makes the base
 *     transport record a `network_error` client-outcome. One stuck envelope
 *     therefore reports as an unbounded number of lost events, which is why
 *     `network_error` (3,467/week) dwarfs `accepted` (54/week) even though the
 *     transport delivers correctly mid-page. Most of that count is the same few
 *     envelopes re-counted, not thousands of distinct errors.
 *   - New envelopes pile up behind the stuck head until the queue hits its cap
 *     and the SDK starts dropping *new* events instead of evicting the old one.
 *     That is the `queue_overflow` in the outcome report, and it means genuine
 *     user-facing errors are lost to one poisoned envelope.
 *
 * ## The bound
 *
 * `retryDelay` starts at 5s and doubles (to a 1 hour ceiling), so it doubles as
 * an attempt counter. Giving up once it passes five minutes allows roughly six
 * retries spanning ~10 minutes — comfortably longer than a deploy rolls the
 * containers behind `/_e`, which is the transient failure the queue exists to
 * ride out, while still guaranteeing the queue drains.
 *
 * Dropping such an envelope loses nothing that was not already lost: it has
 * been failing for ten minutes. It unblocks everything queued behind it.
 */
export const MAX_RETRY_DELAY_MS = 300_000

/**
 * Whether an envelope has any retry budget left.
 *
 * Returning `false` makes the SDK rethrow instead of re-queueing, so the
 * envelope is discarded and the next one in the queue gets its turn.
 */
export const shouldStoreEnvelope = (_envelope, _error, retryDelay) =>
  retryDelay <= MAX_RETRY_DELAY_MS

/**
 * The bound above, plus a restart of the drain loop.
 *
 * Giving up is not enough on its own. The SDK only schedules the next drain
 * from the two paths that *keep* an envelope:
 *
 *     if (await shouldQueue(...)) { ...store...; flushWithBackOff(); return {} }
 *     else { throw e }                    // <- nothing scheduled
 *
 * and the retry that threw is swallowed by an internal `.catch()`. So the
 * moment we discard the poisoned envelope the pump stops, and everything behind
 * it stays queued until some later send happens to restart it. That would trade
 * one stuck queue for another.
 *
 * `flush()` with no timeout is the SDK's own way to ask for a drain
 * (`timeout === undefined` schedules `flushIn(MIN_DELAY)`), so we use it to
 * hand the queue straight to the next envelope.
 */
export const makeBoundedShouldStore = (getTransport) => (envelope, error, retryDelay) => {
  if (shouldStoreEnvelope(envelope, error, retryDelay)) {
    return true
  }

  // Deferred: we are still inside the SDK's catch block, and flush() reaches
  // into the same timer this call is about to unwind out of.
  queueMicrotask(() => {
    try {
      getTransport()?.flush()
    } catch { /* a failed restart must not mask the original send error */ }
  })

  return false
}

const offlineTransport = makeBrowserOfflineTransport(makeKeepaliveSafeFetchTransport)

/**
 * The cap is applied here rather than via `transportOptions` in the Sentry
 * config so that wiring the transport cannot silently leave it at the default.
 * A caller-supplied option still wins, which is what the tests rely on.
 */
export const makeOfflineSafeTransport = (options) => {
  let transport

  transport = offlineTransport({
    maxQueueSize: MAX_QUEUE_SIZE,
    shouldStore: makeBoundedShouldStore(() => transport),
    ...options,
  })

  return transport
}
