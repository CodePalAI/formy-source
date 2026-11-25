import { describe, expect, it } from 'vitest'
import { deflateSync } from 'node:zlib'
import { parseEnvelopeDsn, readEnvelopeHeaderLine } from '../../lib/sentry/tunnel.js'

/**
 * A Sentry envelope is only *partly* textual. The header line and each item
 * header are JSON, but item payloads are arbitrary bytes — and Session Replay's
 * `replay_recording` items are zlib-compressed.
 *
 * The tunnel used to read the request body with `readRawBody(event, 'utf8')` so
 * it could find the DSN on the first line. That decodes the compressed payload
 * as text, and every byte sequence that isn't valid UTF-8 becomes U+FFFD, which
 * re-encodes to three bytes where one came in. The payload then no longer
 * matches the `length` declared in its own item header, and Sentry rejects the
 * entire envelope:
 *
 *   400 {"detail":"invalid event envelope",
 *        "causes":["missing newline after header or payload"]}
 *
 * Observed live against production with a real headless browser. It means every
 * session replay this app ever recorded was destroyed in transit, by the tunnel
 * that exists to make delivery reliable — invisibly, because errors and sessions
 * are pure JSON and survive the round-trip untouched.
 *
 * These tests pin the fix: find the header line by scanning for a newline
 * *byte*, decode only that slice, and leave the payload bytes alone.
 */

const DSN = 'https://936e796b4eea3db5d81145676a6694b8@o4504850980732928.ingest.us.sentry.io/4511443775193088'

/** A replay envelope shaped like the ones the browser actually sends. */
function replayEnvelope () {
  const header = Buffer.from(JSON.stringify({ event_id: 'abc123', dsn: DSN }) + '\n')

  // Real rrweb payloads compress well and are full of bytes that are not valid
  // UTF-8 — which is exactly what the old code destroyed.
  const recording = deflateSync(Buffer.from(JSON.stringify([
    { type: 3, timestamp: 1_724_000_000_000, data: { source: 2, positions: [{ x: 12, y: 40 }] } },
    { type: 2, timestamp: 1_724_000_000_100, data: { node: { tagName: 'div', id: 7 } } },
  ])))

  const itemHeader = Buffer.from(
    JSON.stringify({ type: 'replay_recording', length: recording.length }) + '\n',
  )

  return Buffer.concat([header, itemHeader, recording, Buffer.from('\n')])
}

describe('sentry tunnel: binary envelope handling', () => {
  it('proves a utf8 round-trip corrupts a compressed replay payload', () => {
    const original = replayEnvelope()

    // Precisely what `readRawBody(event, 'utf8')` did before forwarding.
    const roundTripped = Buffer.from(original.toString('utf8'), 'utf8')

    expect(roundTripped.equals(original)).toBe(false)
    // It grows, because each invalid byte expands into a 3-byte U+FFFD.
    expect(roundTripped.length).toBeGreaterThan(original.length)
  })

  it('reads the DSN without touching the payload bytes', () => {
    const original = replayEnvelope()

    expect(parseEnvelopeDsn(readEnvelopeHeaderLine(original))).toBe(DSN)

    // The buffer the route forwards is still byte-identical to what arrived.
    expect(original.equals(replayEnvelope())).toBe(true)
  })

  it('handles an envelope whose header line is the whole body', () => {
    const body = Buffer.from(JSON.stringify({ dsn: DSN }))

    expect(parseEnvelopeDsn(readEnvelopeHeaderLine(body))).toBe(DSN)
  })

  it('still works for ordinary json envelopes and for string input', () => {
    const text = JSON.stringify({ dsn: DSN }) + '\n{"type":"event"}\n{"message":"hi"}'

    expect(parseEnvelopeDsn(readEnvelopeHeaderLine(Buffer.from(text)))).toBe(DSN)
    expect(parseEnvelopeDsn(readEnvelopeHeaderLine(text))).toBe(DSN)
  })

  it('decodes multi-byte characters in the header line correctly', () => {
    // The header carries no user text today, but a truncating or byte-wise
    // decoder would mangle this — so pin real UTF-8 decoding of the line.
    const body = Buffer.from(JSON.stringify({ dsn: DSN, note: 'שלום' }) + '\nrest')

    expect(JSON.parse(readEnvelopeHeaderLine(body)).note).toBe('שלום')
  })

  it('returns nothing usable for empty or junk bodies', () => {
    expect(readEnvelopeHeaderLine(Buffer.alloc(0))).toBe('')
    expect(readEnvelopeHeaderLine(undefined)).toBe('')
    expect(parseEnvelopeDsn(readEnvelopeHeaderLine(Buffer.from('not json\n{}')))).toBeUndefined()
  })
})
