import { describe, expect, it } from 'vitest'
import { ref } from 'vue'
import cases from '../fixtures/input-mask-parity.json'
import { useInputMask } from '../../composables/useInputMask.js'

/**
 * `MaskInput.vue` stores what `useInputMask().formatValue()` makes of the
 * typed characters, and `api/app/Rules/InputMaskRule.php` then decides whether
 * that stored value matches the mask. The two read an optional slot (`9?`)
 * differently unless they are kept to one rule: in `99?9-9999` the client
 * spelled six digits `123-456`, a value the server rejects, so a respondent
 * with a two-digit prefix could not submit at all.
 *
 * `api/tests/Unit/Rules/InputMaskParityTest.php` asserts the server's verdict
 * on the same fixture, so a change on either side that is not mirrored fails.
 */

type Case = { mask: string, typed: string, stored: string, display: string, accepted: boolean }

const mask = (pattern: string) => useInputMask(ref(pattern), ref('_'))

describe('masked input values the server accepts', () => {
  it.each(cases as Case[])('stores $typed in $mask as $stored', ({ mask: pattern, typed, stored }) => {
    expect(mask(pattern).formatValue(typed)).toBe(stored)
  })

  it.each(cases as Case[])('shows $stored in $mask as $display', ({ mask: pattern, stored, display }) => {
    expect(mask(pattern).getDisplayValue(stored)).toBe(display)
  })

  it.each(cases as Case[])('keeps $stored in $mask as it is when formatted again', ({ mask: pattern, stored }) => {
    expect(mask(pattern).formatValue(stored)).toBe(stored)
  })

  it('fills an optional slot while the respondent is still typing', () => {
    const { formatValue } = mask('999?-999-9999')
    expect(formatValue('050')).toBe('050')
    expect(formatValue('0501')).toBe('050-1')
    expect(formatValue('05012345')).toBe('050-123-45')
  })
})
