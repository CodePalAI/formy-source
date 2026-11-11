import { describe, expect, it } from 'vitest'
import { conditionsMet } from '../../lib/forms/FormLogicConditionChecker.js'
import {
  DATE_FIELD_REFERENCE_OPERATORS,
  buildFieldReferenceValue,
  dateFieldReferenceCandidates,
  fieldReferenceIncompatibility,
  hasTimeGranularityMismatch,
  isFieldReferenceValue,
  parseFieldReferenceId,
  supportsFieldReference,
} from '../../lib/forms/conditionFieldReference.js'

const startTime = { id: 'start_time', name: 'שעת התחלה', type: 'date', time_only: true }
const endTime = { id: 'end_time', name: 'שעת סיום', type: 'date', time_only: true }
const startDate = { id: 'start_date', name: 'תאריך התחלה', type: 'date' }
const endDateTime = { id: 'end_datetime', name: 'תאריך וזמן סיום', type: 'date', with_time: true }
const stayRange = { id: 'stay', name: 'תקופת שהייה', type: 'date', date_range: true }
const notes = { id: 'notes', name: 'הערות', type: 'text' }

const allFields = [startTime, endTime, startDate, endDateTime, stayRange, notes]

describe('supportsFieldReference', () => {
  it.each(DATE_FIELD_REFERENCE_OPERATORS)('allows the %s operator on a date field', (operator) => {
    expect(supportsFieldReference(startDate, operator)).toBe(true)
  })

  it.each([
    'at_least_x_days_ago',
    'at_least_x_days_from_now',
    'within_past_x_days',
    'within_next_x_days',
    'is_empty',
    'past_week',
    'matches_regex',
  ])('refuses the %s operator, which takes a day count or no value', (operator) => {
    expect(supportsFieldReference(startDate, operator)).toBe(false)
  })

  it('refuses a non-date property', () => {
    expect(supportsFieldReference(notes, 'equals')).toBe(false)
  })

  it('refuses a date-range property, whose answer is a pair', () => {
    expect(supportsFieldReference(stayRange, 'before')).toBe(false)
  })
})

describe('fieldReferenceIncompatibility', () => {
  it('pairs two hours-only fields', () => {
    expect(fieldReferenceIncompatibility(endTime, startTime)).toBeNull()
  })

  it('pairs a plain date with a date-and-time field', () => {
    expect(fieldReferenceIncompatibility(startDate, endDateTime)).toBeNull()
  })

  it('refuses an hours-only target for a date property', () => {
    expect(fieldReferenceIncompatibility(startDate, startTime)).toBe('time_only')
  })

  it('refuses a date target for an hours-only property', () => {
    expect(fieldReferenceIncompatibility(endTime, startDate)).toBe('not_time_only')
  })

  it('refuses a range target whatever the property is', () => {
    expect(fieldReferenceIncompatibility(startDate, stayRange)).toBe('date_range')
    expect(fieldReferenceIncompatibility(endTime, stayRange)).toBe('date_range')
  })
})

describe('dateFieldReferenceCandidates', () => {
  it('offers every other date field, marking the incompatible ones', () => {
    expect(dateFieldReferenceCandidates(allFields, endTime)).toEqual([
      { field: startTime, compatible: true, reason: null },
      { field: startDate, compatible: false, reason: 'not_time_only' },
      { field: endDateTime, compatible: false, reason: 'not_time_only' },
      { field: stayRange, compatible: false, reason: 'date_range' },
    ])
  })

  it('never offers the field the condition is about', () => {
    const ids = dateFieldReferenceCandidates(allFields, startDate).map(({ field }) => field.id)
    expect(ids).not.toContain('start_date')
  })

  it('drops non-date fields entirely', () => {
    const ids = dateFieldReferenceCandidates(allFields, startDate).map(({ field }) => field.id)
    expect(ids).not.toContain('notes')
  })

  it('offers nothing for a range property', () => {
    expect(dateFieldReferenceCandidates(allFields, stayRange)).toEqual([])
  })
})

describe('hasTimeGranularityMismatch', () => {
  it('flags a date-only field compared against a date-and-time field', () => {
    expect(hasTimeGranularityMismatch(startDate, endDateTime)).toBe(true)
    expect(hasTimeGranularityMismatch(endDateTime, startDate)).toBe(true)
  })

  it('stays quiet when both sides carry the same granularity', () => {
    expect(hasTimeGranularityMismatch(startDate, { ...endDateTime, with_time: false })).toBe(false)
    expect(hasTimeGranularityMismatch(endTime, startTime)).toBe(false)
  })
})

describe('buildFieldReferenceValue', () => {
  it('produces the same mention span MentionInput emits', () => {
    expect(buildFieldReferenceValue(startTime)).toBe(
      '<span mention="true" mention-field-id="start_time" mention-field-name="שעת התחלה"'
      + ' mention-fallback="" contenteditable="false" class="mention-item">שעת התחלה</span>',
    )
  })

  it('truncates a long label the way MentionInput does', () => {
    const value = buildFieldReferenceValue({ id: 'x', name: 'a'.repeat(40) })
    expect(value).toContain(`>${'a'.repeat(25)}...</span>`)
    expect(value).toContain(`mention-field-name="${'a'.repeat(40)}"`)
  })

  it('escapes a field name that would otherwise break out of the attribute', () => {
    const value = buildFieldReferenceValue({ id: 'x', name: '"><script>alert(1)</script>' })
    expect(value).not.toContain('<script>')
    expect(parseFieldReferenceId(value)).toBe('x')
  })

  it('returns null without a field id', () => {
    expect(buildFieldReferenceValue({ name: 'no id' })).toBeNull()
  })
})

describe('parseFieldReferenceId', () => {
  it('round-trips a built value', () => {
    expect(parseFieldReferenceId(buildFieldReferenceValue(endTime))).toBe('end_time')
  })

  it('rejects a plain date value', () => {
    expect(isFieldReferenceValue('2026-08-01T09:30:00+03:00')).toBe(false)
    expect(parseFieldReferenceId('2026-08-01T09:30:00+03:00')).toBeNull()
    expect(parseFieldReferenceId(null)).toBeNull()
  })
})

/**
 * Cross-engine parity for an *unanswered* field reference.
 *
 * `resolveConditionValue` collapses "date B" to null when date B has no
 * answer, which is the state every form is in on first render. The server
 * (FormLogicConditionChecker::checkEquals) guards that with `isset()` and
 * reports "not equal"; the browser used to fall through to `null === null` and
 * report "equal". The mirrored PHP cases live in
 * api/tests/Unit/Service/Forms/FormLogicFieldReferenceParityTest.php — keep the
 * two tables in step.
 */
describe('field reference against an unanswered field', () => {
  const reference = buildFieldReferenceValue(endDateTime)

  const evaluate = (operator, formData) =>
    conditionsMet(
      {
        operatorIdentifier: 'and',
        children: [
          {
            identifier: 'start_date',
            value: {
              property_meta: { id: 'start_date', type: 'date' },
              operator,
              value: reference,
            },
          },
        ],
      },
      formData,
    )

  const bothEmpty = { start_date: null, end_datetime: null }

  it.each(DATE_FIELD_REFERENCE_OPERATORS)(
    'reports %s as unmet while both fields are empty',
    (operator) => {
      expect(evaluate(operator, bothEmpty)).toBe(false)
    },
  )

  it('reports does_not_equal as met on a text field while both are empty', () => {
    // `does_not_equal` is not routed on a date property — neither engine has a
    // case for it, both fall through to false — so the negation parity has to be
    // pinned where it is actually dispatched: textConditionMet -> !checkEquals.
    // The browser used to answer false here because it considered two empty
    // fields equal; the server has always answered true.
    expect(
      conditionsMet(
        {
          operatorIdentifier: 'and',
          children: [
            {
              identifier: 'note',
              value: {
                property_meta: { id: 'note', type: 'text' },
                operator: 'does_not_equal',
                value: buildFieldReferenceValue({ id: 'other_note', name: 'Other' }),
              },
            },
          ],
        },
        { note: null, other_note: null },
      ),
    ).toBe(true)
  })

  it.each([
    ['only the referenced field is answered', { start_date: null, end_datetime: '2026-03-01' }],
    ['only the compared field is answered', { start_date: '2026-03-01', end_datetime: null }],
  ])('reports equals as unmet when %s', (_label, formData) => {
    expect(evaluate('equals', formData)).toBe(false)
  })

  it('still matches once both fields carry the same answer', () => {
    // The guard must not swallow a genuine match.
    const answered = { start_date: '2026-03-01', end_datetime: '2026-03-01' }
    expect(evaluate('equals', answered)).toBe(true)
    expect(evaluate('on_or_before', answered)).toBe(true)
    expect(evaluate('on_or_after', answered)).toBe(true)
  })

  it('keeps comparing a literal false, 0 and empty string', () => {
    // PHP's isset() is true for all three, so the guard must be null-specific.
    // Routed through a text property because checkboxConditionMet compares
    // against `true` directly and never reaches checkEquals.
    const check = (value, fieldValue) =>
      conditionsMet(
        {
          operatorIdentifier: 'and',
          children: [
            {
              identifier: 'answer',
              value: { property_meta: { id: 'answer', type: 'text' }, operator: 'equals', value },
            },
          ],
        },
        { answer: fieldValue },
      )

    expect(check(false, false)).toBe(true)
    expect(check(0, 0)).toBe(true)
    expect(check('', '')).toBe(true)
    expect(check(false, true)).toBe(false)
  })
})
