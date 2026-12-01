import { describe, expect, it } from 'vitest'
import {
  MAX_CONDITION_DEPTH,
  conditionsMet,
  hasCompleteConditions,
  hasIncompleteConditions,
} from '../../lib/forms/FormLogicConditionChecker.js'

function nested(depth: number) {
  let node: Record<string, unknown> = {
    identifier: 'field_a',
    value: {
      operator: 'equals',
      property_meta: { id: 'field_a', type: 'text' },
      value: 'yes',
    },
  }
  for (let i = 0; i < depth; i++) {
    node = { operatorIdentifier: 'and', children: [node] }
  }
  return node
}

describe('condition depth guard', () => {
  it('agrees with the PHP constant', () => {
    expect(MAX_CONDITION_DEPTH).toBe(10)
  })

  it('evaluates a tree of a depth someone would actually build', () => {
    expect(conditionsMet(nested(4), { field_a: 'yes' })).toBe(true)
    expect(conditionsMet(nested(4), { field_a: 'no' })).toBe(false)
  })

  it('does not blow the stack on a pathological tree', () => {
    // Without the guard this throws RangeError, which in a public form means
    // a blank page mid-answer and everything typed so far gone.
    expect(() => conditionsMet(nested(50_000), { field_a: 'yes' })).not.toThrow()
    expect(conditionsMet(nested(50_000), { field_a: 'yes' })).toBe(false)
  })

  it('keeps the completeness helpers stack-safe too', () => {
    expect(() => hasCompleteConditions(nested(50_000))).not.toThrow()
    expect(() => hasIncompleteConditions(nested(50_000))).not.toThrow()
  })

  it('returns within a frame budget rather than grinding', () => {
    const start = performance.now()
    conditionsMet(nested(50_000), { field_a: 'yes' })
    expect(performance.now() - start).toBeLessThan(500)
  })

  it('still evaluates a tree sitting exactly on the limit', () => {
    expect(conditionsMet(nested(MAX_CONDITION_DEPTH), { field_a: 'yes' })).toBe(true)
  })
})
