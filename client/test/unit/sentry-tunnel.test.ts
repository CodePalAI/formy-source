import { describe, expect, it } from 'vitest'
import { buildIngestUrl, isAllowedDsn, parseDsn, parseEnvelopeDsn } from '../../lib/sentry/tunnel.js'

/**
 * The tunnel forwards unauthenticated request bodies to a third-party host, so
 * the destination check is the only thing standing between it and an open
 * relay. These tests are mostly about that.
 */

const OURS = 'https://936e796b@o4504850980732928.ingest.us.sentry.io/4511443775193088'

/** A realistic envelope: JSON header line, then item lines. */
function envelope (dsn) {
  return [
    JSON.stringify({ event_id: 'abc', sent_at: '2026-08-15T00:00:00Z', ...(dsn ? { dsn } : {}) }),
    JSON.stringify({ type: 'event' }),
    JSON.stringify({ message: 'boom' }),
  ].join('\n')
}

describe('parseEnvelopeDsn', () => {
  it('reads the dsn out of the envelope header', () => {
    expect(parseEnvelopeDsn(envelope(OURS))).toBe(OURS)
  })

  it('returns undefined for a header with no dsn', () => {
    expect(parseEnvelopeDsn(envelope(null))).toBeUndefined()
  })

  it.each([
    ['empty body', ''],
    ['not json', 'garbage\nmore'],
    ['a json array', '[1,2,3]\n{}'],
    ['a bare string', '"hello"\n{}'],
    ['non-string input', undefined],
  ])('returns undefined for %s', (_label, body) => {
    expect(parseEnvelopeDsn(body)).toBeUndefined()
  })

  it('handles a single-line envelope with no trailing newline', () => {
    expect(parseEnvelopeDsn(JSON.stringify({ dsn: OURS }))).toBe(OURS)
  })
})

describe('parseDsn', () => {
  it('splits a dsn into host, project and public key', () => {
    expect(parseDsn(OURS)).toEqual({
      host: 'o4504850980732928.ingest.us.sentry.io',
      projectId: '4511443775193088',
      publicKey: '936e796b',
    })
  })

  it.each([
    ['no project id', 'https://key@host.example/'],
    ['no public key', 'https://host.example/42'],
    ['not a url', 'nonsense'],
    ['empty', '   '],
  ])('rejects a dsn with %s', (_label, dsn) => {
    expect(parseDsn(dsn)).toBeUndefined()
  })
})

describe('isAllowedDsn', () => {
  it('accepts our own dsn', () => {
    expect(isAllowedDsn(OURS, OURS)).toBe(true)
  })

  /**
   * Each of these is a way to make the tunnel post to somewhere we did not
   * intend. Comparing parsed parts rather than raw strings is what stops them.
   */
  it.each([
    ['another host', 'https://936e796b@evil.example/4511443775193088'],
    ['another project', 'https://936e796b@o4504850980732928.ingest.us.sentry.io/999'],
    ['another key', 'https://deadbeef@o4504850980732928.ingest.us.sentry.io/4511443775193088'],
    ['a lookalike host', 'https://936e796b@o4504850980732928.ingest.us.sentry.io.evil.example/4511443775193088'],
    ['nothing at all', undefined],
  ])('refuses %s', (_label, candidate) => {
    expect(isAllowedDsn(candidate, OURS)).toBe(false)
  })

  it('refuses everything when we have no dsn of our own to compare against', () => {
    expect(isAllowedDsn(OURS, undefined)).toBe(false)
    expect(isAllowedDsn(OURS, '')).toBe(false)
  })
})

describe('buildIngestUrl', () => {
  it('builds the envelope endpoint for a dsn', () => {
    expect(buildIngestUrl(OURS))
      .toBe('https://o4504850980732928.ingest.us.sentry.io/api/4511443775193088/envelope/')
  })

  it('returns undefined for an unusable dsn', () => {
    expect(buildIngestUrl('nonsense')).toBeUndefined()
  })
})
