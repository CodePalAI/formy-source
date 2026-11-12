import { describe, expect, it } from 'vitest'
import {
  allOptionNames,
  availableOptionNames,
  hasOptionConditions,
  optionIsAvailable,
  prunedAnswer,
} from '../../lib/forms/select-option-conditions.js'

/**
 * Conditions on an *answer* rather than on a whole field, so a question can
 * change what it offers based on what came before it — the thing that
 * previously forced authors to build one field per branch.
 *
 * The contract worth pinning: an option with no conditions behaves exactly as
 * it always did (every form built before this exists depends on that), and an
 * answer is only ever dropped when the option it named has genuinely gone out
 * of scope.
 */
const condition = (fieldId, value) => ({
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

const field = (options) => ({
  id: 'town',
  type: 'select',
  select: { options },
})

const REGIONAL = field([
  { id: '1', name: 'חיפה', conditions: condition('region', 'צפון') },
  { id: '2', name: 'תל אביב', conditions: condition('region', 'מרכז') },
  { id: '3', name: 'אחר' },
])

describe('optionIsAvailable', () => {
  it('offers an option that carries no conditions', () => {
    // Every option in every form built before this existed.
    expect(optionIsAvailable({ name: 'חיפה' }, {})).toBe(true)
  })

  it('offers an option whose conditions are half written', () => {
    // The editor writes a row the moment a field is picked. An author who has
    // not finished the thought must not watch their options start vanishing.
    const halfWritten = {
      operatorIdentifier: 'and',
      children: [{ value: { property_meta: { id: 'region', type: 'select' } } }],
    }

    expect(optionIsAvailable({ name: 'חיפה', conditions: halfWritten }, {})).toBe(true)
  })

  it('offers or withholds by the answers so far', () => {
    const option = { name: 'חיפה', conditions: condition('region', 'צפון') }

    expect(optionIsAvailable(option, { region: 'צפון' })).toBe(true)
    expect(optionIsAvailable(option, { region: 'מרכז' })).toBe(false)
    expect(optionIsAvailable(option, {})).toBe(false)
  })

  it('offers an option whose condition tree cannot be read at all', () => {
    // The checker throws on a tree it does not understand. Options are drawn
    // while a respondent is filling the form, so letting that escape would
    // blank the question rather than the one option nobody could configure.
    const broken = {
      operatorIdentifier: 'xor',
      children: [
        { value: { operator: 'equals', property_meta: { id: 'region', type: 'select' }, value: 'צפון' } },
      ],
    }

    expect(optionIsAvailable({ name: 'חיפה', conditions: broken }, { region: 'צפון' })).toBe(true)
  })
})

describe('availableOptionNames', () => {
  it('narrows the list to what the earlier answer allows', () => {
    expect([...availableOptionNames(REGIONAL, { region: 'צפון' })]).toEqual(['חיפה', 'אחר'])
    expect([...availableOptionNames(REGIONAL, { region: 'מרכז' })]).toEqual(['תל אביב', 'אחר'])
  })

  it('keeps unconditional options when nothing has been answered', () => {
    expect([...availableOptionNames(REGIONAL, {})]).toEqual(['אחר'])
  })
})

describe('hasOptionConditions', () => {
  it('is false for an ordinary field, so nothing else runs for one', () => {
    expect(hasOptionConditions(field([{ id: '1', name: 'חיפה' }]))).toBe(false)
    expect(hasOptionConditions({ id: 'x', type: 'text' })).toBe(false)
  })

  it('is true once any option carries a finished condition', () => {
    expect(hasOptionConditions(REGIONAL)).toBe(true)
  })
})

describe('prunedAnswer', () => {
  it('returns the very same answer when nothing needs dropping', () => {
    const answer = ['חיפה']

    // Identity, so a caller can use the result to decide whether to write.
    expect(prunedAnswer(REGIONAL, answer, { region: 'צפון' })).toBe(answer)
  })

  it('leaves a field without option conditions completely alone', () => {
    const plain = field([{ id: '1', name: 'חיפה' }])

    expect(prunedAnswer(plain, 'משהו', {})).toBe('משהו')
  })

  it('clears a single answer whose option has gone out of scope', () => {
    // Otherwise the field holds a choice the respondent can no longer see: in
    // the payload, invisible on screen, and rejected by the server with an
    // error pointing at a field that looks empty.
    expect(prunedAnswer(REGIONAL, 'חיפה', { region: 'מרכז' })).toBeNull()
  })

  it('drops only the out-of-scope entries of a multi answer', () => {
    expect(prunedAnswer(REGIONAL, ['חיפה', 'אחר'], { region: 'מרכז' })).toEqual(['אחר'])
  })

  it('never drops an answer that was not one of the options', () => {
    // A value typed into an "other" box, or an option a respondent created.
    // Dropping it would delete something nobody can get back.
    expect(prunedAnswer(REGIONAL, 'קרית שמונה', { region: 'מרכז' })).toBe('קרית שמונה')
    expect(prunedAnswer(REGIONAL, ['חיפה', 'קרית שמונה'], { region: 'מרכז' }))
      .toEqual(['קרית שמונה'])
  })

  it('leaves an empty answer as it found it', () => {
    expect(prunedAnswer(REGIONAL, null, {})).toBeNull()
    expect(prunedAnswer(REGIONAL, '', {})).toBe('')
  })
})

describe('allOptionNames', () => {
  it('names every option regardless of whether it is on offer', () => {
    expect([...allOptionNames(REGIONAL)]).toEqual(['חיפה', 'תל אביב', 'אחר'])
  })
})
