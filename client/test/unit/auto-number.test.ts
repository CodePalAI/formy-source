import { describe, expect, it } from 'vitest'
import parity from '../fixtures/auto-number-parity.json'
import {
  autoNumberSettings,
  formatAutoNumber,
  formatAutoNumberRange,
  isValidAutoNumber,
  isValidAutoNumberMinDigits,
  isValidAutoNumberPrefix,
  prefixForNewSeries,
} from '../../lib/forms/auto-number.js'

// Pinned to the same fixture as AutoNumberFormatTest.php: the editor previews
// a running number with this code and the server issues it with that one.
describe('running-number format (parity with the server)', () => {
  it.each(parity.format.map(testCase => [testCase.expected, testCase] as const))('formats %s', (_label, testCase) => {
    expect(formatAutoNumber({ prefix: testCase.prefix, minDigits: testCase.min_digits }, testCase.number))
      .toBe(testCase.expected)
  })

  it.each(parity.range.map(testCase => [testCase.expected, testCase] as const))('formats the run %s', (_label, testCase) => {
    expect(formatAutoNumberRange(
      { prefix: testCase.prefix, minDigits: testCase.min_digits },
      testCase.from,
      testCase.to,
      testCase.locale,
    )).toBe(testCase.expected)
  })

  it('accepts and refuses the same prefixes, paddings and numbers', () => {
    for (const prefix of parity.prefix_valid) expect(isValidAutoNumberPrefix(prefix), prefix).toBe(true)
    for (const prefix of parity.prefix_invalid) expect(isValidAutoNumberPrefix(prefix), prefix).toBe(false)
    for (const digits of parity.min_digits_valid) expect(isValidAutoNumberMinDigits(digits), String(digits)).toBe(true)
    for (const digits of parity.min_digits_invalid) expect(isValidAutoNumberMinDigits(digits), String(digits)).toBe(false)
    for (const number of parity.number_valid) expect(isValidAutoNumber(number), String(number)).toBe(true)
    for (const number of parity.number_invalid) expect(isValidAutoNumber(number), String(number)).toBe(false)
  })
})

describe('running-number settings', () => {
  it('reads a field\'s own keys or plain settings', () => {
    expect(autoNumberSettings({ auto_increment_prefix: ' 2027- ', auto_increment_min_digits: 4 }))
      .toEqual({ prefix: '2027-', minDigits: 4 })
    expect(autoNumberSettings({ prefix: '', minDigits: 0 })).toEqual({ prefix: null, minDigits: null })
    expect(autoNumberSettings({ prefix: 'R', min_digits: '3' })).toEqual({ prefix: 'R', minDigits: 3 })
  })

  it('moves a past year in the prefix to this year for a new series', () => {
    expect(prefixForNewSeries('2027-', 2028)).toBe('2028-')
    expect(prefixForNewSeries('INV/2026/', 2028)).toBe('INV/2028/')
    expect(prefixForNewSeries('2028-', 2028)).toBe('2028-')
    expect(prefixForNewSeries('R-', 2028)).toBe('R-')
    expect(prefixForNewSeries('12027-', 2028)).toBe('12027-')
    expect(prefixForNewSeries(null, 2028)).toBeNull()
  })
})
