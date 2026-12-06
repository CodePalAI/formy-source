import { describe, expect, it } from 'vitest'
import { isFieldAnswered } from '../../lib/forms/answered.js'

describe('isFieldAnswered', () => {
  it('treats the empty primitives as unanswered', () => {
    for (const value of [null, undefined, '']) {
      expect(isFieldAnswered({ type: 'text' }, value)).toBe(false)
    }
  })

  it('counts a filled text answer', () => {
    expect(isFieldAnswered({ type: 'text' }, 'דנה כהן')).toBe(true)
  })

  it('keeps zero as a real answer for a number field', () => {
    expect(isFieldAnswered({ type: 'number' }, 0)).toBe(true)
  })

  // The regression: a required consent box starts as `false`, which the old
  // `![null, undefined, ''].includes(value)` check read as answered, so a blank
  // form opened at 40% and ticking the box moved nothing.
  it('does not count an unchecked required checkbox', () => {
    expect(isFieldAnswered({ type: 'checkbox' }, false)).toBe(false)
    expect(isFieldAnswered({ type: 'checkbox' }, true)).toBe(true)
  })

  it('does not count a dial code as a phone number', () => {
    expect(isFieldAnswered({ type: 'phone_number' }, '+972')).toBe(false)
    expect(isFieldAnswered({ type: 'phone_number' }, '+9725')).toBe(false)
    expect(isFieldAnswered({ type: 'phone_number' }, '+972501234567')).toBe(true)
  })

  it('accepts any non-empty value when the phone field is a plain text input', () => {
    const field = { type: 'phone_number', use_simple_text_input: true }
    expect(isFieldAnswered(field, '03-1234')).toBe(true)
    expect(isFieldAnswered(field, '   ')).toBe(false)
  })

  it('requires at least one star on a rating', () => {
    expect(isFieldAnswered({ type: 'rating' }, 0)).toBe(false)
    expect(isFieldAnswered({ type: 'rating' }, 1)).toBe(true)
  })

  it('counts a deliberate zero on a scale or slider', () => {
    // An NPS question runs 0-10 and the server applies no minimum to either
    // type, so a respondent who picks the lowest point has answered.
    expect(isFieldAnswered({ type: 'scale' }, 0)).toBe(true)
    expect(isFieldAnswered({ type: 'scale' }, 3)).toBe(true)
    expect(isFieldAnswered({ type: 'slider' }, 0)).toBe(true)
  })

  it('does not count an empty list answer', () => {
    expect(isFieldAnswered({ type: 'multi_select' }, [])).toBe(false)
    expect(isFieldAnswered({ type: 'multi_select' }, [null])).toBe(false)
    expect(isFieldAnswered({ type: 'multi_select' }, ['אדום'])).toBe(true)
    expect(isFieldAnswered({ type: 'files' }, [])).toBe(false)
  })

  it('does not count an untouched matrix', () => {
    expect(isFieldAnswered({ type: 'matrix' }, {})).toBe(false)
    expect(isFieldAnswered({ type: 'matrix' }, { שורה: null })).toBe(false)
    expect(isFieldAnswered({ type: 'matrix' }, { שורה: 'כן' })).toBe(true)
  })

  it('counts a matrix only once every row is answered, as MatrixValidationRule does', () => {
    const field = { type: 'matrix', rows: ['שירות', 'מחיר', 'זמינות'], columns: ['טוב', 'רע'] }

    expect(isFieldAnswered(field, { שירות: 'טוב' })).toBe(false)
    expect(isFieldAnswered(field, { שירות: 'טוב', מחיר: 'רע', זמינות: null })).toBe(false)
    expect(isFieldAnswered(field, { שירות: 'טוב', מחיר: 'רע', זמינות: 'טוב' })).toBe(true)
  })

  it('survives a field with no type', () => {
    expect(isFieldAnswered(undefined, 'ערך')).toBe(true)
    expect(isFieldAnswered(undefined, '')).toBe(false)
  })
})
