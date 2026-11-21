import { describe, expect, it } from 'vitest'
import fixture from '../fixtures/computed-parity.json'
import {
  DEFAULT_DURATION_FORMAT,
  DEFAULT_DURATION_STYLE,
  DURATION_FORMATS,
  DURATION_STYLES,
  formatDuration,
  isLtrDurationFormat,
} from '../../lib/forms/computed/formatDuration.js'
import { resolveComputedDisplay } from '../../lib/forms/computed/timeDifference.js'

type Case = {
  name: string
  seconds: number | string | null
  options: Record<string, unknown>
  expected: string | null
}

const cases = fixture.cases as Case[]

describe('formatDuration', () => {
  it.each(cases.map((testCase) => [testCase.name, testCase] as const))('%s', (_name, testCase) => {
    expect(formatDuration(testCase.seconds, testCase.options)).toBe(testCase.expected)
  })

  it('exposes the formats and styles the builder offers', () => {
    expect(DURATION_FORMATS).toEqual([
      'hours_minutes',
      'days_hours',
      'clock',
      'minutes',
      'decimal_hours',
    ])
    expect(DURATION_STYLES).toEqual(['long', 'short'])
    expect(DURATION_FORMATS).toContain(DEFAULT_DURATION_FORMAT)
    expect(DURATION_STYLES).toContain(DEFAULT_DURATION_STYLE)
  })

  it('never emits a seconds component, because the picker is minute granular', () => {
    DURATION_FORMATS.forEach((format) => {
      const output = formatDuration(3661, { format, locale: 'he' })
      expect(output).not.toMatch(/שנ|שני[^י]|second/)
    })
  })

  it('never returns an empty string for a finite input', () => {
    const inputs = [0, 1, 59, 60, 3600, 86400, -1]
    DURATION_FORMATS.forEach((format) => {
      DURATION_STYLES.forEach((style) => {
        inputs.forEach((seconds) => {
          const he = formatDuration(seconds, { format, style, locale: 'he' })
          const en = formatDuration(seconds, { format, style, locale: 'en' })
          expect(he).toBeTruthy()
          expect(en).toBeTruthy()
        })
      })
    })
  })

  it('marks only the numeric read-outs as left-to-right', () => {
    expect(isLtrDurationFormat('clock')).toBe(true)
    expect(isLtrDurationFormat('decimal_hours')).toBe(true)
    expect(isLtrDurationFormat('hours_minutes')).toBe(false)
    expect(isLtrDurationFormat('days_hours')).toBe(false)
    expect(isLtrDurationFormat('minutes')).toBe(false)
  })

  it('rounds to the nearest minute rather than truncating', () => {
    expect(formatDuration(29, { locale: 'en' })).toBe('0 minutes')
    expect(formatDuration(31, { locale: 'en' })).toBe('1 minute')
    expect(formatDuration(3629, { locale: 'en' })).toBe('1 hour')
    expect(formatDuration(3631, { locale: 'en' })).toBe('1 hour and 1 minute')
  })

  // `ימ׳` is not an accepted Hebrew abbreviation the way `שע׳` and `דק׳` are;
  // it reads as a typo. The short style therefore spells days out in full,
  // including the dual form.
  it('spells Hebrew days out even in the short style', () => {
    const options = { format: 'days_hours', style: 'short', locale: 'he' }

    expect(formatDuration(90000, options)).toBe('יום 1 שע׳')
    expect(formatDuration(176400, options)).toBe('יומיים 1 שע׳')
    expect(formatDuration(262800, options)).toBe('3 ימים 1 שע׳')
    expect(formatDuration(90000, options)).not.toContain('ימ׳')
  })

  // `days_hours` used to stop at hours, so 50h30m read "יומיים ושעתיים" — the
  // half hour vanished — and anything under an hour collapsed to "0 שעות".
  it('carries minutes through the days_hours format', () => {
    expect(formatDuration(181800, { format: 'days_hours', locale: 'he' }))
      .toBe('יומיים, שעתיים ו-30 דקות')
    expect(formatDuration(181800, { format: 'days_hours', locale: 'en' }))
      .toBe('2 days, 2 hours and 30 minutes')
    expect(formatDuration(1800, { format: 'days_hours', locale: 'he' })).toBe('30 דקות')
  })

  it('joins three segments as a list and two with the connector alone', () => {
    expect(formatDuration(90000, { format: 'days_hours', locale: 'he' })).toBe('יום ושעה')
    expect(formatDuration(90000, { format: 'days_hours', locale: 'en' })).toBe('1 day and 1 hour')
    expect(formatDuration(91800, { format: 'days_hours', locale: 'en' }))
      .toBe('1 day, 1 hour and 30 minutes')
  })
})

type DisplayCase = {
  name: string
  property: Record<string, unknown>
  value: number | string | null
  locale: string
  expected: string
}

const displayCases = fixture.display_cases as DisplayCase[]

// The negative and empty branches decide what a respondent reads when the two
// dates are filled in reverse, or not yet filled at all. Both are far more
// common than the happy path, and both must read identically on the client and
// on every server-rendered surface (email, export, PDF).
describe('resolveComputedDisplay', () => {
  it.each(displayCases.map((testCase) => [testCase.name, testCase] as const))('%s', (_name, testCase) => {
    const result = resolveComputedDisplay(testCase.property, testCase.value, { locale: testCase.locale })
    expect(result.text).toBe(testCase.expected)
  })

  it('pins clock and decimal output left-to-right, and lets worded output follow the form', () => {
    const clock = resolveComputedDisplay(
      { type: 'computed', mode: 'time_difference', output_format: 'clock' },
      12600,
      { locale: 'he' },
    )
    const worded = resolveComputedDisplay(
      { type: 'computed', mode: 'time_difference', output_format: 'hours_minutes' },
      12600,
      { locale: 'he' },
    )

    expect(clock.dir).toBe('ltr')
    expect(worded.dir).toBeNull()
  })

  it('reports the negative case so callers can style it as an explanation', () => {
    const result = resolveComputedDisplay(
      { type: 'computed', mode: 'time_difference', negative_text: 'הפוך' },
      -60,
      { locale: 'he' },
    )

    expect(result.isNegative).toBe(true)
    expect(result.text).toBe('הפוך')
  })
})
