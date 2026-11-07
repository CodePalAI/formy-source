import { describe, expect, it } from 'vitest'
import { resolveRepeaterEntryState } from '../../lib/forms/repeater-computed.js'
import { validateRepeaterDependencies } from '../../lib/forms/repeater-conditions.js'
import { normalizePhoneInput } from '../../lib/forms/phone-input-value.js'
import phoneCases from '../fixtures/phone-input-value-parity.json'

function fixture(scope = 'form', hidden = false, simple = false, prefix = '+972', reference = false) {
  const phone = {
    id: 'phone', name: 'Phone', type: 'phone_number',
    hidden, use_simple_text_input: simple, prefill: hidden ? 'IL+972501234567' : undefined,
  }
  const group = {
    id: 'lines', name: 'Lines', type: 'repeater', repeater: {
      version: 2, fields: [
        { id: 'anchor', name: 'Anchor', type: 'text' },
        ...(scope === 'item' ? [phone] : []),
        {
          id: 'detail', name: 'Detail', type: 'text', required: true, show_when: {
            version: 1, conditions: {
              operatorIdentifier: 'and', children: [{
                identifier: reference ? 'expected' : phone.id,
                value: {
                  operator: reference ? 'equals' : 'starts_with',
                  property_meta: reference
                    ? { id: 'expected', type: 'text', scope: 'form' }
                    : { id: phone.id, type: phone.type, scope, ...(scope === 'item' ? { repeater_id: 'lines' } : {}) },
                  value: reference
                    ? { field_ref: { id: phone.id, type: phone.type, scope, ...(scope === 'item' ? { repeater_id: 'lines' } : {}) } }
                    : prefix,
                },
              }],
            },
          },
        },
      ],
    },
  }
  const properties = [
    ...(scope === 'form' ? [phone] : []),
    { id: 'expected', name: 'Expected number', type: 'text' },
    group,
  ]
  expect(validateRepeaterDependencies(properties)).toEqual([])
  return { group, properties }
}

describe('phone values used by item conditions', () => {
  it.each(phoneCases)('normalizes $name idempotently with PHP parity', ({ field, value, expected }) => {
    expect(normalizePhoneInput(field, value)).toEqual(expected)
    expect(normalizePhoneInput(field, expected)).toEqual(expected)
  })

  it.each([
    { scope: 'form', hidden: false }, { scope: 'form', hidden: true },
    { scope: 'item', hidden: false }, { scope: 'item', hidden: true },
  ])('uses the phone number before and after storage in $scope scope (hidden: $hidden)', ({ scope, hidden }) => {
    const { group, properties } = fixture(scope, hidden)
    const entry = { anchor: 'present', detail: 'keep', ...(scope === 'item' ? { phone: 'IL+972501234567' } : {}) }
    const answers = { phone: hidden ? null : 'IL+972501234567', lines: [entry] }
    const before = structuredClone(answers)
    const state = resolveRepeaterEntryState(group, entry, properties, answers)
    expect(state.requiredIds).toContain('detail')
    expect(state.values.detail).toBe('keep')
    expect(resolveRepeaterEntryState(group, entry, properties, { ...answers, phone: '+972501234567' }).requiredIds)
      .toEqual(state.requiredIds)
    expect(answers).toEqual(before)
  })

  it.each(['form', 'item'])('canonicalizes a %s phone on the comparison right-hand side', scope => {
    const { group, properties } = fixture(scope, false, false, '+972', true)
    const entry = { anchor: 'present', detail: 'keep', ...(scope === 'item' ? { phone: 'IL+972501234567' } : {}) }
    const state = resolveRepeaterEntryState(group, entry, properties, {
      phone: 'IL+972501234567', expected: '+972501234567', lines: [entry],
    })
    expect(state.requiredIds).toContain('detail')
    expect(state.values.detail).toBe('keep')
  })

  it.each([false, true])('only treats country marker letters as input in simple-text mode (%s)', simple => {
    const { group, properties } = fixture('form', false, simple, 'IL')
    const entry = { anchor: 'present', detail: 'stale' }
    const state = resolveRepeaterEntryState(group, entry, properties, { phone: 'IL+972501234567', lines: [entry] })
    expect(state.requiredIds.includes('detail')).toBe(simple)
    expect(Object.hasOwn(state.values, 'detail')).toBe(simple)
  })
})
