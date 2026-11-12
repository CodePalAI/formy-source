import { describe, it, expect } from 'vitest'
import { resolveLogicValues, setValueDefinition } from '../../lib/forms/logicValues.js'
import { ref } from 'vue'
import { useFieldState } from '../../lib/forms/composables/useFieldState.js'

/**
 * A rule that writes a value has to be right about two things the author never
 * sees: which rules apply right now, and what happens when one rule's value is
 * the thing another rule's condition reads.
 */

const equals = (fieldId, value) => ({
  operatorIdentifier: 'and',
  children: [
    {
      identifier: fieldId,
      value: {
        operator: 'equals',
        property_meta: { id: fieldId, type: 'select' },
        value,
      },
    },
  ],
})

const field = (id, overrides = {}) => ({
  id,
  name: id,
  type: 'text',
  ...overrides,
})

const withSetValue = (id, conditions, setValue, overrides = {}) =>
  field(id, {
    ...overrides,
    logic: { conditions, actions: ['set-value'], setValue },
  })

const form = (...properties) => ({ properties })

describe('resolveLogicValues', () => {
  it('writes nothing when the form has no rules', () => {
    expect(resolveLogicValues(form(field('a')), { a: 'x' })).toEqual({})
  })

  it('writes a fixed value while the condition holds', () => {
    const definition = form(
      field('source', { type: 'select' }),
      withSetValue('tag', equals('source', 'hospital'), { source: 'literal', value: 'medical' }),
    )

    expect(resolveLogicValues(definition, { source: 'hospital' })).toEqual({ tag: 'medical' })
  })

  it('leaves the answer alone once the condition stops holding', () => {
    const definition = form(
      field('source', { type: 'select' }),
      withSetValue('tag', equals('source', 'hospital'), { source: 'literal', value: 'medical' }),
    )

    expect(resolveLogicValues(definition, { source: 'clinic' })).toEqual({})
  })

  it('copies another answer', () => {
    const definition = form(
      field('billing'),
      field('shipping'),
      withSetValue('shipping_copy', equals('same', 'yes'), { source: 'field', fieldId: 'billing' }),
    )

    expect(resolveLogicValues(definition, { same: 'yes', billing: 'רחוב הרצל 5' }))
      .toEqual({ shipping_copy: 'רחוב הרצל 5' })
  })

  it('copies an unanswered field as empty rather than skipping the rule', () => {
    const definition = form(
      withSetValue('copy', equals('same', 'yes'), { source: 'field', fieldId: 'missing' }),
    )

    // Present-and-null, not absent: the rule applies, and what it found there
    // was nothing. Skipping instead would leave a stale answer in place.
    const resolved = resolveLogicValues(definition, { same: 'yes' })
    expect(Object.hasOwn(resolved, 'copy')).toBe(true)
    expect(resolved.copy).toBeNull()
  })

  it('never fires a rule with nothing to write', () => {
    const definition = form(
      withSetValue('tag', equals('source', 'hospital'), { source: 'literal', value: '   ' }),
    )

    expect(resolveLogicValues(definition, { source: 'hospital' })).toEqual({})
  })

  it('never fires a rule that has not chosen a source field yet', () => {
    const definition = form(
      withSetValue('tag', equals('source', 'hospital'), { source: 'field', fieldId: null }),
    )

    expect(resolveLogicValues(definition, { source: 'hospital' })).toEqual({})
  })

  it('never fires when the action was not chosen', () => {
    const definition = form(
      field('tag', {
        logic: {
          conditions: equals('source', 'hospital'),
          actions: ['hide-block'],
          setValue: { source: 'literal', value: 'medical' },
        },
      }),
    )

    expect(resolveLogicValues(definition, { source: 'hospital' })).toEqual({})
  })

  it('never treats a rule without conditions as applying to everyone', () => {
    const definition = form(
      withSetValue('tag', null, { source: 'literal', value: 'medical' }),
    )

    expect(resolveLogicValues(definition, { source: 'hospital' })).toEqual({})
  })

  it('lets one rule read what another wrote, whatever order they are stored in', () => {
    // `second` is written first in the form, and its condition reads the value
    // `first` produces. One pass would miss it.
    const definition = form(
      withSetValue('second', equals('first', 'medical'), { source: 'literal', value: 'urgent' }),
      withSetValue('first', equals('source', 'hospital'), { source: 'literal', value: 'medical' }),
    )

    expect(resolveLogicValues(definition, { source: 'hospital' }))
      .toEqual({ first: 'medical', second: 'urgent' })
  })

  it('settles instead of looping when two rules feed each other', () => {
    const definition = form(
      withSetValue('a', equals('b', 'yes'), { source: 'literal', value: 'no' }),
      withSetValue('b', equals('a', 'no'), { source: 'literal', value: 'yes' }),
    )

    // The only requirement is that it returns. What it settles on is whatever
    // the last bounded pass produced; the editor warns the author away from
    // building this in the first place.
    expect(() => resolveLogicValues(definition, { b: 'yes' })).not.toThrow()
  })

  it('survives a form with no properties at all', () => {
    expect(resolveLogicValues({}, {})).toEqual({})
    expect(resolveLogicValues(null, null)).toEqual({})
  })
})

describe('setValueDefinition', () => {
  it('reads a finished literal rule', () => {
    expect(setValueDefinition(field('a', { logic: { setValue: { source: 'literal', value: '0' } } })))
      .toEqual({ source: 'literal', value: '0' })
  })

  it('accepts zero as a value', () => {
    // `0` is falsy and is a perfectly ordinary thing to fill a number field
    // with. An emptiness check written as `!value` would drop it.
    expect(setValueDefinition(field('a', { logic: { setValue: { source: 'literal', value: 0 } } })))
      .not.toBeNull()
  })

  it('rejects a rule that has not been finished', () => {
    expect(setValueDefinition(field('a'))).toBeNull()
    expect(setValueDefinition(field('a', { logic: {} }))).toBeNull()
    expect(setValueDefinition(field('a', { logic: { setValue: { source: 'literal' } } }))).toBeNull()
    expect(setValueDefinition(field('a', { logic: { setValue: { source: 'nonsense', value: 'x' } } }))).toBeNull()
  })
})

describe('a required field the rule is filling in', () => {
  // The browser locks a forced field, so if it stayed required a rule that
  // copies from a question left blank would leave the respondent with an empty
  // field they cannot type into and a submission that will not go through.
  // `AnswerFormRequest` drops `required` for exactly the same ids.
  const stateFor = (fieldOverrides, data, logicValues) => {
    const properties = [field('source'), field('target', fieldOverrides)]
    const { getState } = useFieldState(
      ref(data),
      ref({ properties }),
      ref(null),
      ref({}),
      ref(logicValues),
    )
    return getState(properties[1])
  }

  it('stops asking for a value the form is supplying', () => {
    expect(stateFor({ required: true }, {}, { target: null }))
      .toMatchObject({ required: false, disabled: true })
  })

  it('still asks when no rule is filling it in', () => {
    expect(stateFor({ required: true }, {}, {}))
      .toMatchObject({ required: true, disabled: false })
  })

  it('stops asking even when the rule found a value', () => {
    // Redundant while the value is there — `required` would pass anyway — but
    // the field is locked either way, so the obligation never belonged to the
    // respondent.
    expect(stateFor({ required: true }, {}, { target: 'dana@example.com' }))
      .toMatchObject({ required: false, disabled: true })
  })
})
