import { describe, expect, it } from 'vitest'
import fixture from '../fixtures/computed-option-scores.json'
import {
  applySelectOptionScores,
  optionScoresByLabel,
  scoredSelectFields,
  totalScoreRange,
  summedScoreRange,
} from '../../lib/forms/computed/optionScores.js'
import { resolveLiveComputedValues } from '../../lib/forms/computed/timeDifference.js'

type Case = {
  name: string
  properties: Array<Record<string, unknown>>
  values: Record<string, unknown>
  expected: Record<string, unknown>
}

describe('select option scores, in parity with the server resolver', () => {
  for (const testCase of fixture.cases as Case[]) {
    it(testCase.name, () => {
      expect(applySelectOptionScores(testCase.properties, testCase.values)).toEqual(testCase.expected)
    })
  }

  it('does not mutate the submission it is given', () => {
    // The labels are what the results table, notifications and exports show;
    // only the formula's view of the answer is numeric.
    const properties = [{
      id: 'q1',
      type: 'select',
      option_scores_enabled: true,
      select: { options: [{ id: 'a', name: 'כן', score: 4 }] },
    }]
    const values = { q1: 'כן' }

    applySelectOptionScores(properties, values)

    expect(values).toEqual({ q1: 'כן' })
  })
})

describe('the questionnaire total a computed field can reach', () => {
  const question = (id: string, scores: number[], type = 'select') => ({
    id,
    type,
    option_scores_enabled: true,
    [type]: { options: scores.map((score, index) => ({ id: `${id}-${index}`, name: `${id}-${index}`, score })) },
  })

  it('adds the extremes of every scored question', () => {
    expect(totalScoreRange([question('a', [1, 2, 3, 4]), question('b', [1, 2, 3, 4])]))
      .toEqual({ min: 2, max: 8 })
  })

  it('reads a multi-select as any subset, not as one pick', () => {
    // Every positive option can be chosen at once, so the ceiling is their sum.
    expect(totalScoreRange([question('a', [1, 2, 4], 'multi_select')]))
      .toEqual({ min: 0, max: 7 })
  })

  it('counts every negative option towards the floor of a multi-select', () => {
    expect(totalScoreRange([question('a', [-3, -1, 5], 'multi_select')]))
      .toEqual({ min: -4, max: 5 })
  })

  it('ignores questions whose author never turned scoring on', () => {
    const unscored = { id: 'b', type: 'select', select: { options: [{ id: 'x', name: 'x', score: 99 }] } }

    expect(scoredSelectFields([question('a', [1, 5]), unscored]).map((field) => field.id)).toEqual(['a'])
    expect(totalScoreRange([question('a', [1, 5]), unscored])).toEqual({ min: 1, max: 5 })
  })

  it('has no range at all when nothing is scored', () => {
    expect(totalScoreRange([{ id: 'b', type: 'text' }])).toBeNull()
  })

  it('limits a computed score range to its actual summed sources, including repeated terms', () => {
    const fields = [question('a', [1, 4]), question('b', [10, 20])]
    expect(summedScoreRange(fields, '{a}')).toEqual({ min: 1, max: 4 })
    expect(summedScoreRange(fields, '{a} + {a}')).toEqual({ min: 2, max: 8 })
    expect(summedScoreRange(fields, '{a} + {b}')).toEqual({ min: 11, max: 24 })
  })

  it.each(['', '-{a}', '{a} - {b}', '{a} * {b}', '({a} + {b}) / 2', '{a} + {missing}'])(
    'does not substitute a questionnaire-wide sum for %s',
    formula => expect(summedScoreRange([question('a', [1, 4]), question('b', [10, 20])], formula)).toBeNull(),
  )
})

describe('option score lookup', () => {
  it('is keyed by the label a submission actually stores', () => {
    const property = {
      id: 'q1',
      type: 'select',
      option_scores_enabled: true,
      select: { options: [{ id: 'opt-uuid', name: 'מסכים מאוד', score: 4 }] },
    }

    // Keyed by name rather than by id: `mapSelectOptionsForRenderer` emits
    // `value: option.name`, so the name is what comes back on the submission.
    expect(optionScoresByLabel(property)).toEqual({ 'מסכים מאוד': 4 })
  })
})

describe('live computed values over a scored questionnaire', () => {
  const scoredQuestion = (id: string) => ({
    id,
    name: id,
    type: 'select',
    option_scores_enabled: true,
    select: {
      options: [
        { id: `${id}-low`, name: `${id} נמוך`, score: 1 },
        { id: `${id}-high`, name: `${id} גבוה`, score: 4 },
      ],
    },
  })

  const form = {
    properties: [
      scoredQuestion('q1'),
      scoredQuestion('q2'),
      { id: 'total', name: 'Total', type: 'computed', formula: '{q1} + {q2}' },
    ],
  }

  it('totals the points of the chosen labels', () => {
    expect(resolveLiveComputedValues(form, { q1: 'q1 גבוה', q2: 'q2 נמוך' })).toEqual({ total: 5 })
  })

  it('shows nothing until the whole questionnaire is answered', () => {
    // A partial total would read as a real, and misleadingly low, result.
    expect(resolveLiveComputedValues(form, { q1: 'q1 גבוה' })).toEqual({})
  })
})
