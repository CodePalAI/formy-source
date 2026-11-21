/**
 * Envelope parsing and validation for the Sentry tunnel.
 *
 * ## Why a tunnel exists at all
 *
 * The browser SDK posts straight to `*.ingest.us.sentry.io`, which is on every
 * mainstream ad/tracker blocklist. A blocked request fails at the network layer,
 * so the SDK records a `network_error` client-outcome and the event is gone.
 *
 * That is not a theoretical loss. Over the seven days before this was written,
 * production reported:
 *
 *   | category                  | accepted | network_error |
 *   |---------------------------|----------|---------------|
 *   | transaction (mostly SSR)  |   16,510 |            48 |
 *   | error (browser)           |       32 |         1,222 |
 *   | session (browser)         |        0 |           537 |
 *
 * Server-side traffic was untouched while the browser lost ~97% of its errors,
 * and tiny session envelopes failed just as hard as large ones — so this is not
 * a payload-size or `keepalive` problem, it is the origin being blocked. For
 * four consecutive days the browser produced 877 errors and delivered none,
 * which is why the issue stream looked reassuringly empty.
 *
 * Routing envelopes through our own origin makes them ordinary first-party
 * requests that blocklists have no rule for.
 *
 * ## Why this file is only parsing
 *
 * A tunnel is an HTTP forwarder, and a forwarder that accepts any destination is
 * an open proxy — anyone could make our domain post arbitrary bodies to
 * arbitrary hosts. Everything here exists to pin the destination to our own
 * project before a single byte is forwarded. Keeping it as pure functions is
 * what lets that be tested without standing up Nitro.
 */

/**
 * Decodes *only* the envelope's first line, leaving the rest as bytes.
 *
 * An envelope is only partly textual. The header line and the per-item headers
 * are JSON, but item payloads are arbitrary bytes — `replay_recording` items are
 * zlib-compressed. Decoding the whole body as UTF-8 to find the DSN corrupts
 * those payloads: invalid byte sequences become U+FFFD, which re-encodes to
 * three bytes where one came in, so the payload no longer matches the `length`
 * declared in its own item header and Sentry rejects the entire envelope with
 * `400 {"detail":"invalid event envelope"}`.
 *
 * So we find the first newline by scanning for the byte `0x0a` and decode only
 * that slice. UTF-8 is self-synchronising and `0x0a` cannot appear inside a
 * multi-byte sequence, so this is safe on arbitrary binary input.
 *
 * @param {Buffer|Uint8Array|string|undefined} body Raw envelope body.
 * @returns {string} The header line, or `''` when there is nothing to read.
 */
export function readEnvelopeHeaderLine (body) {
  if (body === undefined || body === null) return ''

  // Already text: no bytes at risk, just take the first line.
  if (typeof body === 'string') {
    const newline = body.indexOf('\n')
    return newline === -1 ? body : body.slice(0, newline)
  }

  if (body.length === 0) return ''

  let newline = -1
  for (let i = 0; i < body.length; i++) {
    if (body[i] === 0x0a) {
      newline = i
      break
    }
  }

  const headerBytes = newline === -1 ? body : body.subarray(0, newline)

  return new TextDecoder().decode(headerBytes)
}

/**
 * A Sentry envelope is newline-delimited: the first line is a JSON header, and
 * that header carries the DSN the SDK intended to send to.
 *
 * @param {string} body Raw envelope body.
 * @returns {string|undefined} The DSN, or `undefined` if this is not a usable envelope.
 */
export function parseEnvelopeDsn (body) {
  if (typeof body !== 'string' || body === '') return undefined

  const firstLine = body.slice(0, body.indexOf('\n') === -1 ? body.length : body.indexOf('\n'))

  let header
  try {
    header = JSON.parse(firstLine)
  } catch {
    return undefined
  }

  if (!header || typeof header !== 'object') return undefined

  return typeof header.dsn === 'string' && header.dsn !== '' ? header.dsn : undefined
}

/**
 * Splits a DSN into the pieces the ingest URL needs.
 *
 * @param {string} dsn
 * @returns {{host: string, projectId: string, publicKey: string}|undefined}
 */
export function parseDsn (dsn) {
  if (typeof dsn !== 'string' || dsn.trim() === '') return undefined

  let url
  try {
    url = new URL(dsn.trim())
  } catch {
    return undefined
  }

  // A DSN is `https://<publicKey>@<host>/<projectId>`.
  const projectId = url.pathname.replace(/^\/+/, '').split('/').filter(Boolean).pop()

  if (!url.hostname || !url.username || !projectId) return undefined

  return { host: url.hostname, projectId, publicKey: url.username }
}

/**
 * True when an envelope's DSN targets exactly the project we are willing to
 * forward to. Compares the parts rather than the raw strings so a differing
 * secret half, protocol or trailing slash cannot open the relay up.
 *
 * @param {string|undefined} candidate DSN taken from the envelope header.
 * @param {string|undefined} allowed   Our own configured DSN.
 */
export function isAllowedDsn (candidate, allowed) {
  const a = parseDsn(candidate)
  const b = parseDsn(allowed)

  if (!a || !b) return false

  return a.host === b.host && a.projectId === b.projectId && a.publicKey === b.publicKey
}

/**
 * The ingest endpoint an envelope for `dsn` must be forwarded to.
 *
 * @param {string} dsn
 * @returns {string|undefined}
 */
export function buildIngestUrl (dsn) {
  const parts = parseDsn(dsn)
  if (!parts) return undefined

  return `https://${parts.host}/api/${parts.projectId}/envelope/`
}
