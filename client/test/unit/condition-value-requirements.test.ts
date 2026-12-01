import { describe, expect, it } from 'vitest'
import OpenFilters from '../../data/open_filters.json'
import {
  VALUE_TAKING_OPERATORS,
  operatorNeedsValue,
} from '../../lib/forms/conditionValueRequirements.js'

/**
 * `conditionValueRequirements.js` is a precomputed slice of `open_filters.json`,
 * kept separate so the 27 KB source file stays out of the public form bundle.
 * That trade is only safe while the two agree, which is what this file checks.
 */
function deriveFromSource() {
  const derived = {}

  for (const [type, definition] of Object.entries(OpenFilters)) {
    derived[type] = Object.entries(definition.comparators || {})
      .filter(([, comparator]) => {
        const format = comparator.format ?? null
        const expectedType = comparator.expected_type ?? null

        if (format === null && expectedType === null) return false

        if (
          expectedType === 'boolean' &&
          format?.type === 'enum' &&
          Array.isArray(format?.values) &&
          format.values.length === 1
        ) {
          return false
        }

        if (
          expectedType === 'object' &&
          format?.type === 'empty' &&
          format?.values === '{}'
        ) {
          return false
        }

        return true
      })
      .map(([operator]) => operator)
      .sort()
  }

  return derived
}

describe('conditionValueRequirements', () => {
  it('matches open_filters.json exactly', () => {
    const derived = deriveFromSource()

    // Sort the shipped lists too: only membership is meaningful, and an author
    // reordering the map by hand should not fail the build.
    const shipped = Object.fromEntries(
      Object.entries(VALUE_TAKING_OPERATORS).map(([type, operators]) => [
        type,
        [...operators].sort(),
      ]),
    )

    expect(shipped).toEqual(derived)
  })

  it('covers every field type in open_filters.json', () => {
    expect(Object.keys(VALUE_TAKING_OPERATORS).sort()).toEqual(
      Object.keys(OpenFilters).sort(),
    )
  })

  it('treats value-free operators as needing no input', () => {
    expect(operatorNeedsValue('email', 'is_empty')).toBe(false)
    expect(operatorNeedsValue('date', 'past_week')).toBe(false)
    expect(operatorNeedsValue('checkbox', 'is_checked')).toBe(false)
  })

  it('treats value-taking operators as needing input', () => {
    expect(operatorNeedsValue('date', 'before')).toBe(true)
    expect(operatorNeedsValue('text', 'contains')).toBe(true)
    expect(operatorNeedsValue('number', 'greater_than')).toBe(true)
  })

  it('keeps unmapped legacy operators value-free', () => {
    // checkbox `equals`/`does_not_equal` predate `is_checked` and are absent
    // from open_filters.json; treating them as needing a value would retire
    // every rule an author wrote before the rename.
    expect(operatorNeedsValue('checkbox', 'equals')).toBe(false)
    expect(operatorNeedsValue('checkbox', 'does_not_equal')).toBe(false)
    expect(operatorNeedsValue('made_up_type', 'equals')).toBe(false)
  })
})
