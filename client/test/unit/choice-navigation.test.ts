import { describe, expect, it } from 'vitest'
import { getChoiceNavigationIndex } from '../../lib/forms/choice-navigation.js'

describe('choice navigation', () => {
  it.each([
    ['rtl', 'ArrowLeft', 2], ['rtl', 'ArrowRight', 0],
    ['ltr', 'ArrowRight', 2], ['ltr', 'ArrowLeft', 0],
    ['rtl', 'ArrowDown', 2], ['rtl', 'ArrowUp', 0],
  ] as const)('moves %s %s to index %s', (direction, key, expected) => {
    expect(getChoiceNavigationIndex(key, 1, { count: 3, direction })).toBe(expected)
  })

  it('keeps Home and End logical, skips unavailable items, and wraps only when requested', () => {
    const options = { count: 5, isDisabled: (index: number) => [0, 2, 4].includes(index) }
    expect(getChoiceNavigationIndex('Home', 3, options)).toBe(1)
    expect(getChoiceNavigationIndex('End', 1, options)).toBe(3)
    expect(getChoiceNavigationIndex('ArrowDown', 1, options)).toBe(3)
    expect(getChoiceNavigationIndex('ArrowDown', 3, options)).toBe(1)
    expect(getChoiceNavigationIndex('ArrowDown', 3, { ...options, wrap: false })).toBe(3)
  })

  it('enters at the first or last available item and handles empty/all-disabled choices', () => {
    expect(getChoiceNavigationIndex('ArrowDown', -1, { count: 3, isDisabled: index => index === 0 })).toBe(1)
    expect(getChoiceNavigationIndex('ArrowUp', -1, { count: 3 })).toBe(2)
    expect(getChoiceNavigationIndex('Home', -1, { count: 0 })).toBe(-1)
    expect(getChoiceNavigationIndex('End', 0, { count: 3, isDisabled: () => true })).toBe(-1)
  })

  it('does not treat activation, shortcuts or Tab as focus navigation', () => {
    for (const key of ['Enter', ' ', 'A', 'Tab', 'Escape', 'constructor']) {
      expect(getChoiceNavigationIndex(key, 0, { count: 3 })).toBeNull()
    }
  })
})
