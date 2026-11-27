import { describe, expect, it } from 'vitest'
import { MAX_URL_LENGTH, externalLinkEmail, externalLinkUrl, mailtoHref } from '../../lib/forms/external-link-url.js'
import fixture from '../fixtures/external-link-vectors.json'

// The vectors ExternalLinkSanitizer::url() and ::email() are held to as well
// (api/tests/Unit/Service/Forms/ExternalLinkSanitizerTest.php), so the
// submissions screen and the notification email link the same answers.
// `client_expected` marks the few inputs the client refuses and the server
// links; the server's test reads `expected` only.
type Vector = { name: string, input: unknown, expected: string | null, client_expected?: string | null }
const vectors = fixture as { url: Vector[], email: Vector[] }
const clientExpected = (vector: Vector) => 'client_expected' in vector ? vector.client_expected : vector.expected

// A respondent's draft skips the email rule and the length limit, and the
// owner's screen runs these per answer: each call must stay well inside a
// frame, whatever the input.
const FAST_MS = 50
function timed<T>(call: () => T): { result: T, ms: number } {
  const start = performance.now()
  const result = call()
  return { result, ms: performance.now() - start }
}

describe('externalLinkUrl matches ExternalLinkSanitizer::url()', () => {
  it.each(vectors.url.map(vector => [vector.name, vector] as const))('%s', (_, vector) => {
    expect(externalLinkUrl(vector.input)).toBe(clientExpected(vector))
  })

  it('counts the length limit in characters, as mb_strlen() does', () => {
    const prefix = 'https://example.co.il/'
    const longest = prefix + 'א'.repeat(MAX_URL_LENGTH - prefix.length)

    expect(externalLinkUrl(longest)).toBe(longest)
    expect(externalLinkUrl(`${longest}א`)).toBeNull()
  })

  it('refuses what it cannot read as text', () => {
    expect(externalLinkUrl(undefined)).toBeNull()
    expect(externalLinkUrl({ href: 'https://example.com' })).toBeNull()
  })

  it('reads the escaped invisible characters in the vectors', () => {
    const input = (name: string) => vectors.url.find(vector => vector.name === name)?.input

    expect(input('a right-to-left override in the label')).toBe('https://example.com/\u202Egnp.exe')
    expect(input('a zero-width space')).toBe('https://example.com/\u200Bx')
  })
})

describe('externalLinkEmail matches ExternalLinkSanitizer::email()', () => {
  it.each(vectors.email.map(vector => [vector.name, vector] as const))('%s', (_, vector) => {
    expect(externalLinkEmail(vector.input)).toBe(clientExpected(vector))
  })

  it('is stricter than the server only on quoted or escaped local parts', () => {
    const stricter = vectors.email.filter(vector => 'client_expected' in vector)

    expect(stricter.map(vector => vector.name)).toEqual([
      'a quoted local part',
      'an escaped quote in a quoted local part',
    ])
    for (const vector of stricter) {
      expect(vector.client_expected).toBeNull()
      expect(String(vector.input)).toMatch(/["\\]/)
    }
    expect(vectors.url.some(vector => 'client_expected' in vector)).toBe(false)
  })

  it('refuses what it cannot read as text', () => {
    expect(externalLinkEmail(undefined)).toBeNull()
    expect(externalLinkEmail({ email: 'dana@example.com' })).toBeNull()
  })
})

describe('linear time on a respondent\'s worst input', () => {
  it.each([
    ['a numeric top-level domain after 125 labels', 'a@' + 'a.'.repeat(125) + '1'],
    ['41 xn-- labels', 'a@' + 'xn--a.'.repeat(41) + '1'],
    ['126 stray quotes', 'a"'.repeat(126) + 'a'],
    ['120 stray quotes before a domain', 'a"'.repeat(120) + 'a@example.com'],
  ])('externalLinkEmail refuses %s in under 50 ms', (_, input) => {
    const { result, ms } = timed(() => externalLinkEmail(input))

    expect(result).toBeNull()
    expect(ms).toBeLessThan(FAST_MS)
  })

  it.each([
    ['externalLinkUrl', externalLinkUrl],
    ['externalLinkEmail', externalLinkEmail],
  ] as const)('%s refuses 100000 inner spaces in under 50 ms', (_, sanitize) => {
    const { result, ms } = timed(() => sanitize('a' + ' '.repeat(100000) + 'a'))

    expect(result).toBeNull()
    expect(ms).toBeLessThan(FAST_MS)
  })

  it('trims exactly what PHP trim() trims, from both ends', () => {
    const phpTrimCharacters = ' \t\n\r\0\v'

    expect(externalLinkUrl(`${phpTrimCharacters}https://example.com/a${phpTrimCharacters}`)).toBe('https://example.com/a')
    expect(externalLinkEmail(`${phpTrimCharacters}dana@example.com${phpTrimCharacters}`)).toBe('dana@example.com')
    // String.prototype.trim() would strip these; PHP keeps them, and the
    // server then refuses the value.
    expect(externalLinkUrl('\u00A0https://example.com/a')).toBeNull()
    expect(externalLinkEmail('dana@example.com\u2028')).toBeNull()
    expect(externalLinkEmail('dana@example.com\f')).toBeNull()
  })
})

describe('mailtoHref encodes as formatEmailLink() does', () => {
  it('rawurlencodes each side of the last @', () => {
    expect(mailtoHref('dana@example.com')).toBe('mailto:dana@example.com')
    expect(mailtoHref('dana+forms@example.com')).toBe('mailto:dana%2Bforms@example.com')
    expect(mailtoHref('"dana"@example.com')).toBe('mailto:%22dana%22@example.com')
    expect(mailtoHref("o'dana!*@example.com")).toBe('mailto:o%27dana%21%2A@example.com')
  })
})
