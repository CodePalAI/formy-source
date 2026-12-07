import { normalizeDsn } from '../../lib/sentry/dsn.js'
import { buildIngestUrl, isAllowedDsn, parseEnvelopeDsn, readEnvelopeHeaderLine } from '../../lib/sentry/tunnel.js'

/**
 * Sentry tunnel: forwards browser envelopes to Sentry from our own origin.
 *
 * See `lib/sentry/tunnel.js` for why this exists — in short, `ingest.sentry.io`
 * is on every mainstream blocklist and the browser was losing ~97% of its
 * errors to `network_error` while server-side reporting looked perfectly
 * healthy.
 *
 * ## The path is deliberately bland, and deliberately not under /api
 *
 * Two separate constraints pin this route's address.
 *
 * First, the edge: `infra/terraform/alb.tf` forwards `/api/*`, `/open/*`,
 * `/forms/assets/*`, `/local/temp/*`, `/broadcasting/*` and `/storage/*` to the
 * Laravel target group, so a Nitro route under any of those is unreachable from
 * a browser — it resolves to an unknown Laravel route and 404s. That is not
 * hypothetical: `server/api/feature-flags.get.js` is server-only for exactly
 * this reason (see `plugins/feature-flags.client.js`). A tunnel there would have
 * taken browser delivery from bad to zero.
 *
 * Second, blocklists match on URLs, and the obvious names (`/sentry`,
 * `/sentry-tunnel`, `/monitoring`) already carry filter rules — a tunnel at one
 * of those reproduces the exact problem it was added to solve.
 *
 * `/_e` satisfies both: outside every edge-routed prefix, and meaningless to a
 * filter list. The underscore prefix follows the convention already used by
 * `_font-proxy` and `__pdf` for internal Nitro routes.
 *
 * `test/unit/sentry-tunnel-route.test.ts` asserts both constraints against the
 * real terraform, so this cannot silently regress. Moving the route means
 * changing `tunnel` in `sentry.client.config.ts` in the same commit.
 */

// Sentry's own envelope cap is 100 MB decompressed, but nothing this app sends
// comes close: the largest are replay segments, a few hundred KB at most. A
// bound here keeps an unauthenticated endpoint from being used to push large
// bodies through our egress.
const MAX_ENVELOPE_BYTES = 1_000_000

// Node signals a half-received request body in several shapes depending on how
// the peer went away: `readRawBody` rejects with a bare `Error: aborted` from
// `node:_http_server`, a socket teardown surfaces as ECONNRESET/ECONNABORTED,
// and a request the runtime has already torn down leaves `req.destroyed` set
// with `req.complete` false. Treat all of them as "the client left", and
// nothing else — an OOM or a bug in a body parser must still reach Sentry.
const CLIENT_DISCONNECT_CODES = new Set(['ECONNRESET', 'ECONNABORTED', 'ERR_STREAM_PREMATURE_CLOSE'])

function isClientDisconnect(error, event) {
  if (error?.message === 'aborted' || CLIENT_DISCONNECT_CODES.has(error?.code)) {
    return true
  }

  const request = event?.node?.req

  return Boolean(request?.destroyed || request?.aborted) && request?.complete !== true
}

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig()
  // Resolved the same way the SDK resolves it, so "the tunnel is open" and
  // "the browser is reporting" can never disagree — a whitespace-only value
  // disables both rather than leaving an endpoint that forwards to nothing.
  const allowedDsn = normalizeDsn(config.public?.SENTRY_DSN_PUBLIC)

  // No DSN means reporting is off for this environment (see lib/sentry/dsn.js).
  // Accept and drop, rather than 4xx-ing: the SDK would treat an error status as
  // a delivery failure and retry, which is pure noise when there is nowhere to
  // deliver to.
  if (!allowedDsn) {
    setResponseStatus(event, 204)
    return null
  }

  // The browser SDK flushes on `pagehide`/`visibilitychange`, so a share of the
  // requests that reach this route are racing a navigation, a closed tab, or a
  // container being drained during a deploy. When the socket dies mid-upload
  // Node rejects the read with `Error: aborted`, which Nitro reports as an
  // unhandled route error — and because this route *is* the Sentry transport,
  // every one of those became an issue in the very project it was meant to
  // feed. There is nothing to act on: the payload is gone and the client
  // already counted it as a failed send. Swallow it and answer 204 so the
  // request finishes cleanly; anything that is not a client disconnect still
  // propagates.
  // Read the body as a Buffer, never as text. An envelope is only partly
  // textual: item payloads are arbitrary bytes, and `replay_recording` items are
  // zlib-compressed. Decoding those as UTF-8 turns every invalid byte sequence
  // into U+FFFD — three bytes out for one in — so the payload stops matching the
  // `length` in its own item header and Sentry rejects the whole envelope with
  //
  //   400 {"detail":"invalid event envelope",
  //        "causes":["missing newline after header or payload"]}
  //
  // Which means every session replay this app has ever recorded was destroyed in
  // transit, by the tunnel that exists to make delivery reliable. It stayed
  // hidden because errors and sessions are pure JSON and survive the round-trip
  // untouched; only replays carry bytes that don't. `false` is h3's "give me the
  // Buffer" encoding, and `$fetch.raw` forwards a Buffer through unmodified.
  let body
  try {
    body = await readRawBody(event, false)
  } catch (error) {
    if (!isClientDisconnect(error, event)) {
      throw error
    }

    setResponseStatus(event, 204)
    return null
  }

  if (!body || body.length === 0) {
    setResponseStatus(event, 400)
    return null
  }

  if (body.length > MAX_ENVELOPE_BYTES) {
    setResponseStatus(event, 413)
    return null
  }

  // Decode only the header line, so the payload bytes are never round-tripped.
  const dsn = parseEnvelopeDsn(readEnvelopeHeaderLine(body))

  // Anything that is not an envelope for *our* project is refused. Without this
  // the route is an open relay pointed at whatever host the caller names.
  if (!isAllowedDsn(dsn, allowedDsn)) {
    setResponseStatus(event, 400)
    return null
  }

  try {
    const response = await $fetch.raw(buildIngestUrl(dsn), {
      method: 'POST',
      body,
      headers: { 'content-type': 'application/x-sentry-envelope' },
      // Read our own errors rather than letting ofetch throw on a 429, so the
      // SDK receives Sentry's real status and can honour its rate limits.
      ignoreResponseError: true,
    })

    // Rate-limit headers are how the SDK learns to back off. Dropping them makes
    // a throttled client hammer the tunnel instead.
    for (const header of ['x-sentry-rate-limits', 'retry-after']) {
      const value = response.headers.get(header)
      if (value) setResponseHeader(event, header, value)
    }

    setResponseStatus(event, response.status)
    return response._data ?? null
  } catch {
    // Sentry itself is unreachable. Report a gateway failure so the SDK records
    // the loss instead of believing the event landed.
    setResponseStatus(event, 502)
    return null
  }
})
