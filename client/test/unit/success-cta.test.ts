import { describe, it, expect } from 'vitest'
import { sanitizeCtaUrl, isExternalCtaUrl } from '../../lib/forms/successCta.js'

describe('sanitizeCtaUrl — success page CTA safety', () => {
  it('allows absolute http(s) URLs', () => {
    expect(sanitizeCtaUrl('https://example.co.il/thanks')).toBe('https://example.co.il/thanks')
    expect(sanitizeCtaUrl('http://example.com')).toBe('http://example.com')
  })

  it('allows mailto and tel links', () => {
    expect(sanitizeCtaUrl('mailto:hi@formy.co.il')).toBe('mailto:hi@formy.co.il')
    expect(sanitizeCtaUrl('tel:+972500000000')).toBe('tel:+972500000000')
  })

  it('allows relative paths and in-page anchors', () => {
    expect(sanitizeCtaUrl('/dashboard')).toBe('/dashboard')
    expect(sanitizeCtaUrl('#section')).toBe('#section')
  })

  it('assumes https for scheme-less domain shorthand', () => {
    expect(sanitizeCtaUrl('example.co.il')).toBe('https://example.co.il')
    expect(sanitizeCtaUrl('example.com/thanks')).toBe('https://example.com/thanks')
  })

  it('returns null for scheme-less non-domain text', () => {
    expect(sanitizeCtaUrl('abc')).toBeNull()
    expect(sanitizeCtaUrl('click here')).toBeNull()
  })

  it('trims surrounding whitespace', () => {
    expect(sanitizeCtaUrl('  https://example.co.il  ')).toBe('https://example.co.il')
  })

  it('rejects javascript: and data: schemes', () => {
    expect(sanitizeCtaUrl('javascript:alert(1)')).toBeNull()
    expect(sanitizeCtaUrl('JavaScript:alert(1)')).toBeNull()
    expect(sanitizeCtaUrl('data:text/html,<script>alert(1)</script>')).toBeNull()
    expect(sanitizeCtaUrl('vbscript:msgbox(1)')).toBeNull()
  })

  it('returns null for empty or nullish input', () => {
    expect(sanitizeCtaUrl('')).toBeNull()
    expect(sanitizeCtaUrl('   ')).toBeNull()
    expect(sanitizeCtaUrl(null)).toBeNull()
    expect(sanitizeCtaUrl(undefined)).toBeNull()
  })
})

describe('isExternalCtaUrl', () => {
  it('flags http(s)/mailto/tel as external', () => {
    expect(isExternalCtaUrl('https://example.com')).toBe(true)
    expect(isExternalCtaUrl('mailto:hi@formy.co.il')).toBe(true)
    expect(isExternalCtaUrl('tel:+972500000000')).toBe(true)
  })

  it('treats relative paths and anchors as internal', () => {
    expect(isExternalCtaUrl('/dashboard')).toBe(false)
    expect(isExternalCtaUrl('#section')).toBe(false)
    expect(isExternalCtaUrl(null)).toBe(false)
  })
})
