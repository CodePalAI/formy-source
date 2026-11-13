import { describe, expect, it } from 'vitest'
import {
  getConditionInputComponent,
  getMentionFields,
} from '../../lib/forms/conditionInputConfig.js'
import { VALUE_TAKING_OPERATORS } from '../../lib/forms/conditionValueRequirements.js'

describe('condition input config', () => {
  it('uses MentionInput for computed conditions', () => {
    expect(getConditionInputComponent({ type: 'computed' })).toBe('MentionInput')
  })

  it('keeps select-like fields on select inputs', () => {
    expect(getConditionInputComponent({ type: 'select' })).toBe('SelectInput')
    expect(getConditionInputComponent({ type: 'multi_select' })).toBe('SelectInput')
  })

  it('excludes the current property while keeping computed fields available', () => {
    const budget = { id: 'budget', name: 'Budget', type: 'number' }
    const email = { id: 'email', name: 'Email', type: 'email' }
    const total = { id: 'computed_total', name: 'Total', type: 'computed' }

    expect(getMentionFields([budget, email, total], budget)).toEqual([email, total])
    expect(getMentionFields([budget, email, total], total)).toEqual([budget, email])
  })

  // A type with no entry renders no value control at all, so a rule like
  // "barcode equals 7290001" could be picked and never finished.
  it('gives every type whose comparators take a value somewhere to type it', () => {
    const withValues = Object.entries(VALUE_TAKING_OPERATORS)
      .filter(([, operators]) => operators.length > 0)
      .map(([type]) => type)

    expect(withValues).toContain('barcode')
    for (const type of withValues) {
      expect(getConditionInputComponent({ type }), type).toBeTruthy()
    }
  })
})
