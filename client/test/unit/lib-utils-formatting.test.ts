import { describe, it, expect } from 'vitest'
import { formatDateTime, formatNumberWithCommas, sanitizeExternalUrl } from '../../lib/utils.js'

/**
 * Phase 3 — locale-aware formatting helpers (pure, no Nuxt runtime).
 *
 * `useRuntimeConfig` is unavailable in the node test env, so the default
 * formatting locale falls back to the hardcoded `'he-IL'` default. These
 * tests pin the Hebrew defaults and the explicit-locale override path.
 */
describe('lib/utils formatters (Phase 3)', () => {
  describe('formatDateTime', () => {
    it('returns empty string for null/undefined/empty input', () => {
      expect(formatDateTime(null)).toBe('')
      expect(formatDateTime(undefined)).toBe('')
      expect(formatDateTime('')).toBe('')
    })

    it('returns empty string for unparsable date input', () => {
      expect(formatDateTime('not-a-date')).toBe('')
      expect(formatDateTime('¯\\_(ツ)_/¯')).toBe('')
    })

    it('formats an ISO date using he-IL by default', () => {
      const out = formatDateTime('2025-04-01T09:15:00Z')
      expect(typeof out).toBe('string')
      expect(out.length).toBeGreaterThan(0)
      // Sanity: Hebrew (he-IL) uses '.' as date separator, not '/'
      expect(out).toMatch(/\./)
    })

    it('accepts a Date instance directly', () => {
      const date = new Date('2025-04-01T09:15:00Z')
      const out = formatDateTime(date)
      expect(typeof out).toBe('string')
      expect(out.length).toBeGreaterThan(0)
    })

    it('normalizes the bare "he" locale string to he-IL', () => {
      const withHe = formatDateTime('2025-04-01T09:15:00Z', 'he')
      const withHeIl = formatDateTime('2025-04-01T09:15:00Z', 'he-IL')
      expect(withHe).toBe(withHeIl)
    })

    it('honors an explicit non-Hebrew locale (en-US)', () => {
      const he = formatDateTime('2025-04-01T09:15:00Z', 'he-IL')
      const en = formatDateTime('2025-04-01T09:15:00Z', 'en-US')
      expect(he).not.toBe(en)
      expect(en).toMatch(/\//) // en-US uses slash date separator
    })

    it('passes through Intl.DateTimeFormat options', () => {
      const date = '2025-04-01T09:15:00Z'
      const short = formatDateTime(date, 'he-IL', { dateStyle: 'short' })
      const long = formatDateTime(date, 'he-IL', { dateStyle: 'long' })
      expect(short).not.toBe(long)
      expect(long.length).toBeGreaterThan(short.length)
    })

    /**
     * Bidi contract. `formatDateTime` is a shared formatter, so it must not bury
     * isolate characters in its return value — its callers carry the `dir`. That
     * puts it outside the automated `toLocaleString` scan in
     * `rtl-bidi-numeric-expressions.test.ts`, so the shapes it produces are
     * pinned here instead: bare options are unsafe and need a caller-side
     * isolate, month-naming options are safe on their own.
     */
    describe('bidi safety of the output shape', () => {
      const date = '2025-04-01T09:15:00Z'
      const ISOLATE = /[\u2066-\u2069\u202a-\u202e]/
      // Two all-numeric runs joined by a neutral — reverses under RTL.
      const TWO_NUMERIC_RUNS = /^[\d.\-/]+,\s[\d:]+$/

      it('never emits bidi control characters of its own', () => {
        expect(formatDateTime(date, 'he-IL')).not.toMatch(ISOLATE)
        expect(formatDateTime(date, 'he-IL', { dateStyle: 'long' })).not.toMatch(ISOLATE)
      })

      it('produces an RTL-unsafe shape with no options, so callers must isolate', () => {
        expect(formatDateTime(date, 'he-IL')).toMatch(TWO_NUMERIC_RUNS)
      })

      it('produces a self-ordering shape once the month is named', () => {
        for (const options of [{ dateStyle: 'medium', timeStyle: 'short' }, { year: 'numeric', month: 'short', day: 'numeric' }]) {
          const formatted = formatDateTime(date, 'he-IL', options)
          expect(formatted, JSON.stringify(options)).not.toMatch(TWO_NUMERIC_RUNS)
          // A strong Hebrew character sets the run's direction on its own.
          expect(formatted, JSON.stringify(options)).toMatch(/[\u0590-\u05ff]/)
        }
      })
    })
  })

  describe('formatNumberWithCommas', () => {
    it('returns the input as-is when not a number', () => {
      expect(formatNumberWithCommas('abc' as unknown as number)).toBe('abc')
      expect(formatNumberWithCommas(null as unknown as number)).toBe(null)
      expect(formatNumberWithCommas(undefined as unknown as number)).toBe(undefined)
    })

    it('formats numbers using he-IL grouping by default', () => {
      const out = formatNumberWithCommas(1234567)
      // he-IL groups with a comma (Western Arabic numerals) like en-US.
      expect(out).toMatch(/1.?234.?567/)
    })

    it('normalizes "he" to he-IL', () => {
      expect(formatNumberWithCommas(1000, 'he')).toBe(formatNumberWithCommas(1000, 'he-IL'))
    })

    it('honors explicit locale override', () => {
      const he = formatNumberWithCommas(12345.6, 'he-IL')
      const de = formatNumberWithCommas(12345.6, 'de-DE')
      expect(he).not.toBe(de)
    })
  })

  describe('sanitizeExternalUrl — acquisition link safety', () => {
    it('allows absolute http(s) URLs unchanged', () => {
      expect(sanitizeExternalUrl('https://www.google.com/search?q=x')).toBe('https://www.google.com/search?q=x')
      expect(sanitizeExternalUrl('http://facebook.com/post/1')).toBe('http://facebook.com/post/1')
    })

    it('allows same-origin relative paths (landing pages)', () => {
      expect(sanitizeExternalUrl('/features/digital-signature')).toBe('/features/digital-signature')
    })

    it('assumes https for scheme-less domain shorthands', () => {
      expect(sanitizeExternalUrl('example.co.il/thanks')).toBe('https://example.co.il/thanks')
    })

    it('rejects protocol-relative and dangerous schemes', () => {
      expect(sanitizeExternalUrl('//evil.com')).toBeNull()
      expect(sanitizeExternalUrl('javascript:alert(1)')).toBeNull()
      expect(sanitizeExternalUrl('JavaScript:alert(1)')).toBeNull()
      expect(sanitizeExternalUrl('data:text/html,<script>alert(1)</script>')).toBeNull()
      expect(sanitizeExternalUrl('vbscript:msgbox(1)')).toBeNull()
    })

    it('rejects empty / non-url values', () => {
      expect(sanitizeExternalUrl('')).toBeNull()
      expect(sanitizeExternalUrl('   ')).toBeNull()
      expect(sanitizeExternalUrl(null)).toBeNull()
      expect(sanitizeExternalUrl(undefined)).toBeNull()
      expect(sanitizeExternalUrl('not a url')).toBeNull()
    })

    it('trims surrounding whitespace', () => {
      expect(sanitizeExternalUrl('  https://example.com  ')).toBe('https://example.com')
    })
  })
})
