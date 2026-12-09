import { describe, it, expect } from 'vitest'
import { redactPath, redactUrl, REDACTED_PATH_PREFIXES } from '../../lib/audit/redact.js'

/**
 * These are the tests for the security property of the tracking beacon.
 *
 * The bug being guarded against was real and shipped in an earlier draft:
 * redaction covered the query string only, so a visitor opening their password
 * reset link had the working token written verbatim into a table that every
 * operator can read and export to CSV. Anyone with audit access could have
 * replayed it and taken the account.
 */
describe('audit url redaction', () => {
  describe('secrets in the path', () => {
    it('removes a password reset token but keeps the route', () => {
      const url = redactUrl('https://formy.co/password/reset/9f8e7d6c5b4a3f2e1d0c')

      expect(url).not.toContain('9f8e7d6c5b4a3f2e1d0c')
      expect(url).toContain('/password/reset/[redacted]')
    })

    it('removes a pro-offer token', () => {
      expect(redactUrl('https://formy.co/pro-offer/eyJhbGciOiJIUzI1NiJ9')).not.toContain('eyJhbGciOiJIUzI1NiJ9')
    })

    it('removes an email verification id', () => {
      expect(redactUrl('https://formy.co/email/verify/4821/abc?expires=1')).not.toContain('4821')
    })

    it('removes evidence copy bearer tokens from browser and API paths', () => {
      expect(redactUrl('https://formy.co/evidence/copies/copy-token/package')).toBe('https://formy.co/evidence/copies/[redacted]/package')
      expect(redactUrl('https://formy.co/api/evidence/copies/copy-token/certificate')).toBe('https://formy.co/api/evidence/copies/[redacted]/certificate')
    })

    it.each(['', '/submit', '/verify/request'])('redacts a signing invitation while preserving %s', (suffix) => {
      const path = `/signing/inert-payload.inert-mac${suffix}`
      const expected = `/signing/[redacted]${suffix}`

      expect(redactPath(path)).toBe(expected)
      expect(redactUrl(`https://example.test${path}`)).toBe(`https://example.test${expected}`)
      expect(redactUrl(path)).toBe(expected)
    })

    /**
     * The route has to survive. "Someone opened a reset link" is precisely the
     * event an audit log exists to show; redacting the whole URL would throw
     * away the finding along with the secret.
     */
    it('keeps enough of the url to identify what was opened', () => {
      expect(redactUrl('https://formy.co/password/reset/tok')).toContain('/password/reset/')
    })

    /**
     * Only the secret segment goes. Anything after it is route structure, not
     * credential, and is worth keeping.
     */
    it('preserves path segments that follow the secret', () => {
      expect(redactPath('/email/verify/4821/hash-part')).toBe('/email/verify/[redacted]/hash-part')
    })

    // The router serves `/Signing/<token>` as the signing page, so a
    // differently cased link is the same credential.
    it('redacts regardless of how the prefix is cased', () => {
      expect(redactPath('/Signing/inert-token/submit')).toBe('/Signing/[redacted]/submit')
      expect(redactPath('/API/Evidence/Copies/copy-token')).toBe('/API/Evidence/Copies/[redacted]')
    })

    it('leaves ordinary paths completely alone', () => {
      for (const path of ['/pricing', '/home', '/templates/contact-form', '/']) {
        expect(redactPath(path)).toBe(path)
      }
    })

    /**
     * Matching is by route prefix rather than by shape, because a reset token
     * and a slug are both opaque strings. A page whose name merely starts with
     * the same letters must not be treated as carrying a secret.
     */
    it('does not redact a path that only resembles a protected prefix', () => {
      expect(redactPath('/password/reset-instructions')).toBe('/password/reset-instructions')
      expect(redactPath('/pro-offer-summary')).toBe('/pro-offer-summary')
      expect(redactPath('/signing-instructions')).toBe('/signing-instructions')
    })

    it('does not redact the bare route with no token on it', () => {
      expect(redactPath('/password/reset')).toBe('/password/reset')
      expect(redactPath('/signing')).toBe('/signing')
    })
  })

  describe('secrets in the query string', () => {
    it('replaces credential-shaped parameters', () => {
      const url = redactUrl('https://formy.co/x?token=SECRET123&signature=abc&q=hello')

      expect(url).not.toContain('SECRET123')
      expect(url).not.toContain('abc')
      expect(url).toContain('q=hello')
    })

    /**
     * A URL with nothing to redact comes back byte-identical. `searchParams`
     * is only written to when a protected key is actually present, so the
     * common case avoids re-serialising the query and turning `%20` into `+`.
     */
    it('keeps ordinary query parameters intact', () => {
      const url = 'https://formy.co/search?q=pricing%20plans&page=2'

      expect(redactUrl(url)).toBe(url)
    })
  })

  /**
   * Fragments are dropped wholesale: they are never sent to a server in a
   * normal request so nothing downstream needs them, and OAuth implicit flows
   * put access tokens there.
   */
  it('drops the fragment entirely', () => {
    expect(redactUrl('https://formy.co/x#access_token=abc123')).not.toContain('abc123')
  })

  describe('inputs that are not really urls', () => {
    /**
     * The dangerous failure mode: a value that will not parse falls through to
     * being logged verbatim. It must still have the path rules applied.
     */
    it('still redacts a bare path that cannot be parsed as a url', () => {
      expect(redactUrl('/password/reset/plaintext-token')).toBe('/password/reset/[redacted]')
    })

    it('resolves a relative path against the given base', () => {
      expect(redactUrl('/pro-offer/tok', 'https://formy.co')).toBe('https://formy.co/pro-offer/[redacted]')
    })

    it.each(['/forms/[form]/edit', '/templates/employment-contract', '/pricing'])('preserves the relative telemetry contract %s', (path) => {
      expect(redactUrl(path)).toBe(path)
    })

    it('survives empty and nullish input without throwing', () => {
      expect(redactUrl(null)).toBe('')
      expect(redactUrl(undefined)).toBe('')
      expect(redactUrl('')).toBe('')
      expect(redactPath(null)).toBe('')
    })
  })

  /**
   * A guard on the list itself. Every prefix has to end in a slash, because the
   * redaction takes what follows the prefix as the secret — a prefix without
   * one would match a sibling route and cut into the middle of its name.
   */
  it('defines every protected prefix as a complete path segment', () => {
    for (const prefix of REDACTED_PATH_PREFIXES) {
      expect(prefix.startsWith('/')).toBe(true)
      expect(prefix.endsWith('/')).toBe(true)
    }
  })
})
