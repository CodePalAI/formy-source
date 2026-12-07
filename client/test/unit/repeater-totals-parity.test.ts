import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { repeaterTotalState } from '../../lib/forms/repeater.js'

/**
 * The server decides whether the lines add up; this component decides what the
 * respondent is told while they type. Two implementations of one rule drift,
 * and the drift is only visible to the person who loses the argument: the form
 * shows an invoice balanced, and the submission is then refused.
 *
 * Both suites assert the same fixture, so a change on either side that is not
 * mirrored fails on both.
 *
 * @see api/tests/Unit/Rules/RepeaterTotalsParityTest.php
 */
const cases = JSON.parse(
  readFileSync(fileURLToPath(new URL('../fixtures/repeater-totals-parity.json', import.meta.url)), 'utf8')
)

describe('repeater totals parity', () => {
  it.each(cases.map(testCase => [testCase.name, testCase]))('%s', (_name, testCase) => {
    const state = repeaterTotalState(testCase.entries, 'amount', testCase.expected)

    if (testCase.balanced === null) {
      expect(state).toBeNull()
      return
    }

    expect(state).not.toBeNull()
    expect(state.balanced).toBe(testCase.balanced)
  })

  it('covers the fixture the server suite reads', () => {
    expect(cases.length).toBeGreaterThanOrEqual(20)
  })
})
