import { describe, expect, it } from 'vitest'
import { clipboardOtpCode, isCompleteOtpCode, normalizeOtpCode } from '~/lib/otp-code.js'
import { isCompleteRecoveryCode, normalizeRecoveryCode } from '~/lib/recovery-code.js'

describe('normalizeOtpCode', () => {
  it('keeps the digits in the order they were typed', () => {
    expect(normalizeOtpCode('569184')).toBe('569184')
  })

  it('accepts the grouped forms authenticator apps and mail clients show', () => {
    expect(normalizeOtpCode('569 184')).toBe('569184')
    expect(normalizeOtpCode('569-184')).toBe('569184')
    expect(normalizeOtpCode(' 569\u00a0184 ')).toBe('569184')
  })

  it('converts Arabic-Indic, extended Arabic-Indic and fullwidth digits', () => {
    expect(normalizeOtpCode('٥٦٩١٨٤')).toBe('569184')
    expect(normalizeOtpCode('۵۶۹۱۸۴')).toBe('569184')
    expect(normalizeOtpCode('５６９１８４')).toBe('569184')
  })

  it('ignores letters and stops at the code length', () => {
    expect(normalizeOtpCode('a5b6c9184 77')).toBe('569184')
    expect(normalizeOtpCode('1234', 4)).toBe('1234')
  })

  it('treats missing input as empty', () => {
    expect(normalizeOtpCode(null)).toBe('')
    expect(normalizeOtpCode(undefined)).toBe('')
  })
})

describe('isCompleteOtpCode', () => {
  it('accepts exactly six ASCII digits', () => {
    expect(isCompleteOtpCode('012345')).toBe(true)
    expect(isCompleteOtpCode('12345')).toBe(false)
    expect(isCompleteOtpCode('1234567')).toBe(false)
    expect(isCompleteOtpCode('12345a')).toBe(false)
    expect(isCompleteOtpCode(null)).toBe(false)
  })
})

describe('clipboardOtpCode', () => {
  it('accepts a copied code alone, in any of its usual groupings', () => {
    expect(clipboardOtpCode('482913')).toBe('482913')
    expect(clipboardOtpCode(' 482 913\n')).toBe('482913')
    expect(clipboardOtpCode('482-913')).toBe('482913')
    expect(clipboardOtpCode('\u200f482\u00a0913\u200e')).toBe('482913')
    expect(clipboardOtpCode('٤٨٢٩١٣')).toBe('482913')
  })

  it('rejects anything that is not just the code', () => {
    expect(clipboardOtpCode('Your code is 482913')).toBe('')
    expect(clipboardOtpCode('20.11.26')).toBe('')
    expect(clipboardOtpCode('26-11-20')).toBe('')
    expect(clipboardOtpCode('123.456')).toBe('')
    expect(clipboardOtpCode('482.913')).toBe('')
    expect(clipboardOtpCode('48 29 13')).toBe('')
    expect(clipboardOtpCode('482  913')).toBe('')
    expect(clipboardOtpCode('482\n913')).toBe('')
    expect(clipboardOtpCode('4829131')).toBe('')
    expect(clipboardOtpCode('054-123-4567')).toBe('')
    expect(clipboardOtpCode('48291')).toBe('')
    expect(clipboardOtpCode('')).toBe('')
    expect(clipboardOtpCode(null)).toBe('')
  })
})

describe('recovery codes', () => {
  it('drops spaces and dashes and upper-cases the code', () => {
    expect(normalizeRecoveryCode(' ab12-cd34 ')).toBe('AB12CD34')
  })

  it('accepts eight letters and digits only', () => {
    expect(isCompleteRecoveryCode('ab12 cd34')).toBe(true)
    expect(isCompleteRecoveryCode('AB12CD3')).toBe(false)
    expect(isCompleteRecoveryCode('123456')).toBe(false)
    expect(isCompleteRecoveryCode('AB12CD3!')).toBe(false)
  })
})
