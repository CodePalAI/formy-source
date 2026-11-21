import { describe, expect, it } from 'vitest'
import FormPropertyLogicRule from '../../lib/forms/FormPropertyLogicRule.js'

/**
 * `isValid()` runs on every save: the editor pipes the whole property list
 * through `validatePropertiesLogic` while it builds the PUT payload. A throw
 * there is not a bad condition being rejected — it is the form becoming
 * unsaveable, because autosave, manual save and publish all re-enter the same
 * code path and all re-throw on the same block.
 *
 * Production hit exactly that: a rule row added before a field was picked
 * carries `value: null`, and the old `=== undefined` guards passed `null`
 * straight through to `condition.value.property_meta`.
 */
const withLogic = (conditions: unknown) => ({
  id: 'blk',
  type: 'text',
  name: 'שדה',
  logic: { conditions, actions: ['hide-block'] },
})

const validCondition = {
  identifier: 'blk_other',
  value: {
    operator: 'equals',
    value: 'כן',
    property_meta: { id: 'blk_other', type: 'text' },
  },
}

describe('FormPropertyLogicRule.isValid', () => {
  it('accepts a fully built condition', () => {
    expect(new FormPropertyLogicRule(withLogic(validCondition)).isValid()).toBe(true)
  })

  it('rejects, without throwing, a condition whose value is null', () => {
    const rule = new FormPropertyLogicRule(withLogic({ identifier: 'blk_other', value: null }))
    expect(() => rule.isValid()).not.toThrow()
    expect(rule.isValid()).toBe(false)
  })

  it.each([
    ['value missing', { identifier: 'x' }],
    ['value not an object', { identifier: 'x', value: 'nope' }],
    ['property_meta null', { identifier: 'x', value: { operator: 'equals', property_meta: null } }],
    ['property_meta not an object', { identifier: 'x', value: { operator: 'equals', property_meta: 3 } }],
    ['property_meta.type null', { identifier: 'x', value: { operator: 'equals', property_meta: { type: null } } }],
    ['operator null', { identifier: 'x', value: { operator: null, property_meta: { type: 'text' } } }],
    ['unknown field type', { identifier: 'x', value: { operator: 'equals', property_meta: { type: 'not-a-type' } } }],
    ['unknown operator', { identifier: 'x', value: { operator: 'not-an-operator', property_meta: { type: 'text' } } }],
  ])('rejects, without throwing, when %s', (_label, condition) => {
    const rule = new FormPropertyLogicRule(withLogic(condition))
    expect(() => rule.isValid()).not.toThrow()
    expect(rule.isValid()).toBe(false)
  })

  it('survives a null child inside an and/or group', () => {
    const rule = new FormPropertyLogicRule(
      withLogic({
        operatorIdentifier: 'and',
        children: [validCondition, null, { identifier: 'y', value: null }],
      }),
    )
    expect(() => rule.isValid()).not.toThrow()
    expect(rule.isValid()).toBe(false)
  })

  it('survives a null property', () => {
    expect(() => new FormPropertyLogicRule(null).isValid()).not.toThrow()
  })

  it('survives a property whose logic is a non-object', () => {
    expect(() => new FormPropertyLogicRule({ id: 'a', type: 'text', logic: 'broken' }).isValid()).not.toThrow()
  })
})
