import { describe, expect, it } from 'vitest'
import fixture from '../fixtures/computed-to-numeric.json'
import { toComputedNumber } from '../../lib/forms/computed/timeDifference.js'

/**
 * The client resolves computed fields live, so a respondent watches the total
 * change as she types. The server resolves them again on submit and stores its
 * own answer. Two coercions of the same string drift silently: the browser read
 * `1e3` as 1 while `is_numeric()` on the server read 1000, so the number on
 * screen and the number saved against the submission were a thousand apart.
 *
 * Both suites assert this fixture, so a change on either side that is not
 * mirrored fails on both.
 *
 * @see api/tests/Unit/Service/Forms/Computed/ComputedToNumericParityTest.php
 */
describe('toComputedNumber parity with ComputedFieldResolver::toNumeric', () => {
  for (const testCase of fixture.cases) {
    it(testCase.name, () => {
      expect(toComputedNumber(testCase.value)).toBe(testCase.expected)
    })
  }
})
