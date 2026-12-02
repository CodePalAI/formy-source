import { describe, expect, it } from 'vitest'
import { fieldDir, inputDir, LTR_INPUT_TYPES } from '~/lib/bidi.js'

describe('the direction of a free-text field', () => {
  it('leaves the attribute off while empty, so the hint and caret sit on the page side', () => {
    expect(fieldDir('')).toBeUndefined()
    expect(fieldDir('  ')).toBeUndefined()
    expect(fieldDir(null)).toBeUndefined()
    expect(fieldDir(undefined)).toBeUndefined()
  })

  it('reads Hebrew right to left even when it opens with a Latin word', () => {
    expect(fieldDir('טופס הרשמה')).toBe('rtl')
    expect(fieldDir('Zoom עם הלקוח')).toBe('rtl')
    expect(fieldDir('PDF לא נגיש')).toBe('rtl')
  })

  it('lets text with no Hebrew take its own direction', () => {
    expect(fieldDir('Registration form!')).toBe('auto')
    expect(fieldDir('050-1234567')).toBe('auto')
    expect(fieldDir(42)).toBe('auto')
  })
})

describe('the direction of a text-entry control', () => {
  it('lets an explicit direction win', () => {
    expect(inputDir({ dir: 'ltr', value: 'שלום', fallback: 'rtl' })).toBe('ltr')
    expect(inputDir({ dir: 'rtl', type: 'email', fallback: 'ltr' })).toBe('rtl')
  })

  it('sets addresses, secrets, numbers and pickers left to right', () => {
    for (const type of ['email', 'password', 'url', 'tel', 'number', 'date', 'time', 'datetime-local', 'month', 'week', 'color']) {
      expect(LTR_INPUT_TYPES.has(type), type).toBe(true)
      expect(inputDir({ type, value: '', fallback: 'rtl' }), type).toBe('ltr')
    }
    expect(inputDir({ type: 'EMAIL', fallback: 'rtl' })).toBe('ltr')
  })

  it('follows the surrounding direction while a text field is empty', () => {
    expect(inputDir({ type: 'text', value: '', fallback: 'rtl' })).toBe('rtl')
    expect(inputDir({ type: 'text', value: null, fallback: 'ltr' })).toBe('ltr')
    expect(inputDir({ type: 'search', fallback: 'rtl' })).toBe('rtl')
  })

  it('follows a text field\'s own content once typed', () => {
    expect(inputDir({ type: 'text', value: 'Dana Cohen', fallback: 'rtl' })).toBe('auto')
    expect(inputDir({ type: 'text', value: 'דנה כהן', fallback: 'ltr' })).toBe('rtl')
  })
})
