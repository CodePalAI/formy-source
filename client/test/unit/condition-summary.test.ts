import { describe, expect, it } from 'vitest'
import {
  buildConditionSummary,
  conditionSummaryText,
} from '../../lib/forms/conditionSummary.js'

/**
 * The advanced-logic panel used to collapse a whole condition tree behind
 * "2 rules", which told an author how much was configured and nothing about
 * what — so the only way to check a field's dependency was to reopen the
 * builder and re-read it. These cover the readable summary that replaced it.
 */

const properties = [
  { id: 'name', name: 'שם מלא', type: 'text' },
  { id: 'age', name: 'גיל', type: 'number' },
  { id: 'terms', name: 'תנאי שימוש', type: 'checkbox' },
  { id: 'start', name: 'תאריך התחלה', type: 'date' },
]

/** Stand-in for `$t`: echoes the key so assertions stay readable. */
const translate = (key: string, named?: Record<string, unknown>) => {
  const dictionary: Record<string, string> = {
    'form_logic.operators.and': 'וגם',
    'form_logic.operators.or': 'או',
    'form_logic.comparators.equals': 'שווה ל',
    'form_logic.comparators.greater_than': 'גדול מ',
    'form_logic.comparators.is_checked': 'מסומן',
    'form_logic.comparators.before': 'לפני',
    'form_logic.summary.deleted_field': 'שדה שנמחק',
  }
  if (key === 'form_logic.summary.more') return `ועוד ${named?.count}`
  return dictionary[key] ?? key
}

const leaf = (id: string, type: string, operator: string, value: unknown = undefined) => ({
  identifier: id,
  value: {
    operator,
    ...(value === undefined ? {} : { value }),
    property_meta: { id, type },
  },
})

const group = (operatorIdentifier: string, children: unknown[]) => ({
  operatorIdentifier,
  children,
})

const summarize = (tree: unknown, limit = 4) =>
  buildConditionSummary(tree, { properties, translate, limit })

describe('buildConditionSummary', () => {
  it('names the field, the comparison and the value', () => {
    const summary = summarize(group('and', [leaf('name', 'text', 'equals', 'דני')]))

    expect(summary.total).toBe(1)
    expect(summary.parts).toEqual([
      expect.objectContaining({
        kind: 'condition',
        fieldName: 'שם מלא',
        operator: 'שווה ל',
        value: 'דני',
        incomplete: false,
      }),
    ])
  })

  it('joins siblings with the group operator', () => {
    const summary = summarize(
      group('or', [leaf('name', 'text', 'equals', 'דני'), leaf('age', 'number', 'greater_than', 18)]),
    )

    expect(conditionSummaryText(summary, translate)).toBe('שם מלא שווה ל־דני או גיל גדול מ־18')
  })

  it('omits the value for comparators that never take one', () => {
    // `is_checked` fills in an implicit `true`; printing it would read as if
    // the author had typed the word "true" into the rule.
    const summary = summarize(group('and', [leaf('terms', 'checkbox', 'is_checked', true)]))

    expect(summary.parts[0]).toMatchObject({ operator: 'מסומן', value: null, incomplete: false })
  })

  it('flags a condition whose value was never filled in', () => {
    const summary = summarize(group('and', [leaf('name', 'text', 'equals')]))

    expect(summary.incomplete).toBe(true)
    expect(summary.parts[0]).toMatchObject({ incomplete: true })
  })

  it('treats an empty string as a real value', () => {
    // `hasCompleteConditions` enforces `equals ""`, so the summary must not
    // contradict the runtime by calling it unfinished.
    const summary = summarize(group('and', [leaf('name', 'text', 'equals', '')]))

    expect(summary.incomplete).toBe(false)
  })

  it('marks a condition pointing at a deleted field', () => {
    const summary = summarize(group('and', [leaf('gone', 'text', 'equals', 'x')]))

    expect(summary.parts[0]).toMatchObject({ fieldMissing: true, fieldName: 'שדה שנמחק' })
  })

  it('resolves a mention value to the referenced field name', () => {
    const mention =
      '<span mention mention-field-id="start" mention-field-name="ישן">ישן</span>'
    const summary = summarize(group('and', [leaf('start', 'date', 'before', mention)]))

    // The stored name goes stale on rename, so the live property list wins.
    expect(summary.parts[0]).toMatchObject({ value: 'תאריך התחלה' })
  })

  it('brackets a nested group and unwraps a pointless one', () => {
    const nested = group('and', [
      leaf('name', 'text', 'equals', 'דני'),
      group('or', [leaf('age', 'number', 'greater_than', 18), leaf('terms', 'checkbox', 'is_checked', true)]),
    ])

    expect(conditionSummaryText(summarize(nested), translate)).toBe(
      'שם מלא שווה ל־דני וגם (גיל גדול מ־18 או תנאי שימוש מסומן)',
    )

    const pointless = group('and', [
      leaf('name', 'text', 'equals', 'דני'),
      group('or', [leaf('age', 'number', 'greater_than', 18)]),
    ])

    expect(conditionSummaryText(summarize(pointless), translate)).toBe(
      'שם מלא שווה ל־דני וגם גיל גדול מ־18',
    )
  })

  it('truncates without leaving a dangling joiner or bracket', () => {
    const tree = group('and', [
      leaf('name', 'text', 'equals', 'דני'),
      group('or', [leaf('age', 'number', 'greater_than', 18), leaf('terms', 'checkbox', 'is_checked', true)]),
    ])

    const summary = summarize(tree, 2)

    expect(summary.total).toBe(3)
    expect(summary.shown).toBe(2)
    expect(summary.truncated).toBe(true)
    expect(conditionSummaryText(summary, translate)).toBe(
      'שם מלא שווה ל־דני וגם (גיל גדול מ־18) ועוד 1',
    )
  })

  it('shortens a long value instead of pushing the panel wide', () => {
    const summary = summarize(group('and', [leaf('name', 'text', 'equals', 'א'.repeat(80))]))

    expect(summary.parts[0].value).toHaveLength(32)
    expect(summary.parts[0].value.endsWith('…')).toBe(true)
  })

  describe('date values', () => {
    /**
     * A date field stores an ISO timestamp, which is neither what the author
     * picked nor what the form prints. Rendering it raw dropped
     * `2026-08-01T09:30:00+03:00` into the middle of a Hebrew sentence.
     */
    it('prints a date the way every other surface prints it', () => {
      // No offset: parsed as local time, so the assertion holds in any TZ.
      const summary = summarize(group('and', [leaf('start', 'date', 'before', '2026-08-01T09:30:00')]))

      expect(summary.parts[0].value).toBe('01/08/2026')
    })

    it('appends the clock only when the field asks for one', () => {
      const withTime = [{ ...properties[3], with_time: true }]
      const summary = buildConditionSummary(
        group('and', [leaf('start', 'date', 'before', '2026-08-01T09:30:00')]),
        { properties: withTime, translate },
      )

      expect(summary.parts[0].value).toBe('01/08/2026 09:30')
    })

    it('leaves a time-only field exactly as stored', () => {
      const timeOnly = [{ ...properties[3], time_only: true }]
      const summary = buildConditionSummary(
        group('and', [leaf('start', 'date', 'before', '09:30')]),
        { properties: timeOnly, translate },
      )

      expect(summary.parts[0].value).toBe('09:30')
    })

    it('leaves a relative operator as the day count it is', () => {
      // `within_past_x_days` takes a number of days; formatting it as a
      // calendar date would invent a meaning the rule does not have.
      const summary = summarize(group('and', [leaf('start', 'date', 'within_past_x_days', 7)]))

      expect(summary.parts[0].value).toBe('7')
    })

    it('does not mangle a value that is not a parseable date', () => {
      const summary = summarize(group('and', [leaf('start', 'date', 'before', 'not-a-date')]))

      expect(summary.parts[0].value).toBe('not-a-date')
    })
  })

  it('returns nothing for an empty or absent tree', () => {
    expect(summarize(null)).toMatchObject({ parts: [], total: 0, truncated: false })
    expect(summarize(group('and', []))).toMatchObject({ parts: [], total: 0 })
  })
})

describe('Hebrew bound prefixes', () => {
  // "שווה ל" and "גדול מ" end in a letter that is written joined to the word
  // after it. Rendered as two separate runs they arrive with a space and the
  // preposition dangles — the tell of translated software. The renderer joins
  // them with a maqaf, and this flag is what tells it to.
  const partFor = (operator: string, value: unknown, id = 'name', type = 'text') =>
    buildConditionSummary(
      { operatorIdentifier: 'and', children: [leaf(id, type, operator, value)] },
      { properties, translate },
    ).parts.find((part: any) => part.kind === 'condition')

  it('marks a comparator that ends in a bound prefix', () => {
    expect(partFor('equals', 'תל אביב')).toMatchObject({ operator: 'שווה ל', attachValue: true })
    expect(partFor('greater_than', 5, 'age', 'number')).toMatchObject({ attachValue: true })
  })

  it('leaves a comparator that is a whole word alone', () => {
    expect(partFor('before', '2026-01-01', 'start', 'date')).toMatchObject({ attachValue: false })
  })

  it('never attaches when there is no value to attach to', () => {
    expect(partFor('is_checked', undefined, 'terms', 'checkbox')).toMatchObject({ attachValue: false })
  })
})
