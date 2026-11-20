import { describe, expect, it } from 'vitest'
import { ref } from 'vue'
import { useInputMask } from '../../composables/useInputMask.js'

/**
 * Coverage for the hand-rolled mask engine that backs `MaskInput.vue`.
 *
 * The engine is Formy-local (no npm masking library) and is mirrored by
 * `api/app/Rules/InputMaskRule.php`, so the Israeli presets shipped in
 * `InputMaskOptions.vue` are asserted here against the client half.
 */
const mask = (pattern, slotChar = '_') => useInputMask(ref(pattern), ref(slotChar))

describe('useInputMask — pattern validation', () => {
  it('accepts an empty mask', () => {
    expect(mask('').isValidMask.value).toBe(true)
  })

  it('accepts the documented token and literal set', () => {
    expect(mask('(999) 999-9999').isValidMask.value).toBe(true)
    expect(mask('aa-99?').isValidMask.value).toBe(true)
    expect(mask('*** ***').isValidMask.value).toBe(true)
  })

  it('rejects literals outside the allowed set', () => {
    expect(mask('999/999').isValidMask.value).toBe(false)
    expect(mask('05X-000').isValidMask.value).toBe(false)
  })
})

describe('useInputMask — formatting', () => {
  it('injects literals only once the next character justifies them', () => {
    const { formatValue } = mask('999-999-9999')
    expect(formatValue('05')).toBe('05')
    expect(formatValue('052')).toBe('052')
    expect(formatValue('0521')).toBe('052-1')
    expect(formatValue('0521234')).toBe('052-123-4')
    expect(formatValue('0521234567')).toBe('052-123-4567')
  })

  it('never emits a trailing separator the server would reject', () => {
    // Regression: upstream appended every literal unconditionally, so a
    // partially typed value was stored as "05--" and InputMaskRule rejected it.
    const { formatValue } = mask('9999 9999 9999 9999')
    expect(formatValue('4580')).toBe('4580')
    expect(formatValue('45801')).toBe('4580 1')
  })

  it('ignores characters the token rejects', () => {
    const { formatValue } = mask('999')
    expect(formatValue('12a3')).toBe('12')
  })

  it('drops input beyond the mask capacity', () => {
    const { formatValue } = mask('9999999')
    expect(formatValue('12345678901')).toBe('1234567')
  })

  it('is idempotent when re-formatting an already-masked value', () => {
    const { formatValue } = mask('99-999-9999')
    const once = formatValue('031234567')
    expect(formatValue(once)).toBe(once)
  })

  it('leaves the value untouched when no mask is set', () => {
    const { formatValue } = mask('')
    expect(formatValue('שלום')).toBe('שלום')
  })
})

describe('useInputMask — unmasking', () => {
  it('strips literals back to the raw characters', () => {
    const { getUnmaskedValue } = mask('999-999-9999')
    expect(getUnmaskedValue('052-123-4567')).toBe('0521234567')
  })

  it('strips the slot character too', () => {
    const { getUnmaskedValue } = mask('999-999-9999')
    expect(getUnmaskedValue('052-1__-____')).toBe('0521')
  })
})

describe('useInputMask — display value', () => {
  it('renders slot characters for every empty required position', () => {
    expect(mask('999-999-9999').getDisplayValue('')).toBe('___-___-____')
  })

  it('honours a custom slot character', () => {
    expect(mask('99-999-9999', '#').getDisplayValue('')).toBe('##-###-####')
  })

  it('fills left to right as the value grows', () => {
    const { getDisplayValue } = mask('999-999-9999')
    expect(getDisplayValue('052')).toBe('052-___-____')
    expect(getDisplayValue('0521234567')).toBe('052-123-4567')
  })
})

describe('useInputMask — optional tokens', () => {
  it('does not require an optional trailing token', () => {
    const { isComplete } = mask('99-999-9999?')
    expect(isComplete('03-123-456')).toBe(true)
  })

  it('still requires the non-optional tokens', () => {
    const { isComplete } = mask('999999999')
    expect(isComplete('12345')).toBe(false)
    expect(isComplete('123456789')).toBe(true)
  })

  it('treats any value as complete when there is no mask', () => {
    expect(mask('').isComplete('anything')).toBe(true)
  })
})

describe('useInputMask — Israeli presets shipped in the editor', () => {
  const cases = [
    { name: 'mobile', pattern: '999-999-9999', raw: '0521234567', display: '052-123-4567' },
    { name: 'landline', pattern: '99-999-9999', raw: '031234567', display: '03-123-4567' },
    { name: 'national id', pattern: '999999999', raw: '123456782', display: '123456782' },
    { name: 'postal code', pattern: '9999999', raw: '9414219', display: '9414219' },
    { name: 'card', pattern: '9999 9999 9999 9999', raw: '4580123412341234', display: '4580 1234 1234 1234' },
  ]

  it.each(cases)('formats a full $name', ({ pattern, raw, display }) => {
    const { formatValue, isValidMask, isComplete } = mask(pattern)
    expect(isValidMask.value).toBe(true)
    expect(formatValue(raw)).toBe(display)
    expect(isComplete(display)).toBe(true)
  })

  it.each(cases)('round-trips a $name back to its digits', ({ pattern, raw, display }) => {
    expect(mask(pattern).getUnmaskedValue(display)).toBe(raw)
  })

  it('reports an incomplete mobile number as incomplete', () => {
    const { isComplete } = mask('999-999-9999')
    expect(isComplete('052-123')).toBe(false)
  })
})

describe('useInputMask — mask placeholder used for the aria label', () => {
  it('exposes the literal-bearing pattern', () => {
    expect(mask('999-999-9999').getMaskPlaceholder.value).toBe('999-999-9999')
  })

  it('is empty when no mask is configured', () => {
    expect(mask('').getMaskPlaceholder.value).toBe('')
  })
})
