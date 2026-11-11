import { createTransport } from '@sentry/core'
import { clearCachedImplementation, getNativeImplementation } from '@sentry-internal/browser-utils'

/**
 * Backport of the `keepalive` accounting fix that upstream shipped in
 * `@sentry/browser` 10.x, applied to the 9.x transport we run.
 *
 * ## The defect
 *
 * `makeFetchTransport` tracks how many bytes and how many requests are in
 * flight so it can decide whether to set fetch's `keepalive` flag:
 *
 *     keepalive: pendingBodySize <= 60000 && pendingCount < 15
 *
 * `keepalive` is what stops the browser cancelling an in-flight request when
 * the user navigates away — which is precisely when errors are sent, and which
 * the SDK's own source comment names as the cause of `network_error`
 * client-outcomes.
 *
 * In 9.x both counters are decremented **only inside the success `.then()`**.
 * A request that rejects therefore leaks its size and its slot forever. Since
 * `pendingBodySize` never returns to zero, a single failed envelope larger than
 * 60 KB permanently pins `keepalive` to `false` for the rest of the page's
 * life — so every later event is sent unprotected and is cancelled by the next
 * navigation, which fails again, and so on. It is a one-way ratchet: the
 * transport does not recover even after the network does.
 *
 * ## Why it hit this app so hard
 *
 * `SENTRY_ERROR_REPLAY_SAMPLE_RATE` is `1.0`, so every browser error flushes a
 * Session Replay segment down the *same* transport as the error itself. Replay
 * segments are comfortably over 60 KB, so one cancelled flush was enough to
 * disable `keepalive` for good. That matches the production outcome data, where
 * the loss tracks whether a category travels beside a replay flush rather than
 * which tier sent it:
 *
 *   | category    | accepted | network_error |
 *   |-------------|----------|---------------|
 *   | error       |       21 |           285 |
 *   | session     |        0 |           158 |
 *   | transaction |   15,736 |             8 |
 *
 * ## The fix
 *
 * Move the decrements into a `finally`, exactly as upstream 10.x does, so a
 * rejected request releases its budget. Everything else — the thresholds, the
 * header mapping, using the *native* fetch so an ad-blocker-wrapped
 * `window.fetch` cannot cause a rejection loop — is upstream's behaviour,
 * unchanged.
 *
 * Delete this module when the SDK is upgraded to 10.x; the fix is in the box
 * from that version on.
 *
 * @see https://github.com/getsentry/sentry-javascript/pull/7553
 */
export function makeKeepaliveSafeFetchTransport (options, nativeFetch = getNativeImplementation('fetch')) {
  let pendingBodySize = 0
  let pendingCount = 0

  async function makeRequest (request) {
    if (!nativeFetch) {
      clearCachedImplementation('fetch')
      throw new Error('No fetch implementation available')
    }

    const requestSize = request.body.length

    // Decide `keepalive` *before* charging the budget, and charge only if the
    // request actually uses it.
    //
    // The 64 KiB quota the fetch spec defines applies solely to requests sent
    // with `keepalive: true`; a `keepalive: false` request draws on it not at
    // all. Charging every request regardless — which is what upstream does, and
    // what this backport originally copied — means one large in-flight body
    // strips protection from every small envelope sent beside it, even though
    // the large one is consuming none of the quota it is being billed for.
    //
    // That is the second, subtler half of the `network_error` story. A ~370 KB
    // replay segment is correctly sent without `keepalive`, but it held
    // `pendingBodySize` far above the threshold for its entire upload. Replays
    // flush on `pagehide` — exactly when errors are sent, and with
    // `SENTRY_ERROR_REPLAY_SAMPLE_RATE` at `1.0` every error flushes one — so
    // the error travelling alongside it lost `keepalive` and was cancelled by
    // the navigation. Transactions are sent mid-session, never beside a replay
    // flush, and were delivered normally. The outcome data shows exactly that
    // split.
    const useKeepalive = pendingBodySize + requestSize <= 60000 && pendingCount < 15

    if (useKeepalive) {
      pendingBodySize += requestSize
      pendingCount++
    }

    const requestOptions = {
      body: request.body,
      method: 'POST',
      referrerPolicy: 'strict-origin',
      headers: options.headers,
      keepalive: useKeepalive,
      ...options.fetchOptions,
    }

    try {
      const response = await nativeFetch(options.url, requestOptions)

      return {
        statusCode: response.status,
        headers: {
          'x-sentry-rate-limits': response.headers.get('X-Sentry-Rate-Limits'),
          'retry-after': response.headers.get('Retry-After'),
        },
      }
    } catch (error) {
      clearCachedImplementation('fetch')
      throw error
    } finally {
      // The whole point of the backport: release the budget whether the request
      // succeeded or failed, so one failure cannot disable `keepalive` forever.
      // Only release what was actually charged.
      if (useKeepalive) {
        pendingBodySize -= requestSize
        pendingCount--
      }
    }
  }

  return createTransport(options, makeRequest)
}
