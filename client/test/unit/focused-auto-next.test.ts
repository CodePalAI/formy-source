import { describe, expect, it } from 'vitest'
import { shouldAutoAdvanceFocusedField } from '../../lib/forms/focused-auto-next.js'

describe('shouldAutoAdvanceFocusedField', () => {
  it('preserves current focused behavior while the feature is off', () => {
    expect(shouldAutoAdvanceFocusedField({
      featureEnabled: false,
      fieldType: 'select',
      autoNext: false,
    })).toBe(true)
  })

  it('honors auto_next=false for selection fields while enabled', () => {
    expect(shouldAutoAdvanceFocusedField({
      featureEnabled: true,
      fieldType: 'select',
      autoNext: false,
    })).toBe(false)
  })

  it('keeps non-selection fields on their existing path', () => {
    expect(shouldAutoAdvanceFocusedField({
      featureEnabled: true,
      fieldType: 'text',
      autoNext: false,
    })).toBe(true)
  })

  it('stays on a selection field that offers to remember the choice, so the control stays reachable', () => {
    for (const featureEnabled of [false, true]) {
      expect(shouldAutoAdvanceFocusedField({
        featureEnabled,
        fieldType: 'select',
        autoNext: true,
        offersRemember: true,
      })).toBe(false)
    }
    expect(shouldAutoAdvanceFocusedField({
      featureEnabled: false,
      fieldType: 'text',
      offersRemember: true,
    })).toBe(true)
  })
})