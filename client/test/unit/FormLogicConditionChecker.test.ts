import { afterEach, describe, expect, it, vi } from 'vitest'
import { conditionsMet, hasCompleteConditions, hasIncompleteConditions } from '../../lib/forms/FormLogicConditionChecker.js'

describe('FormLogicConditionChecker computed variables', () => {
  it('evaluates numeric computed variable equality', () => {
    const conditions = {
      operatorIdentifier: undefined,
      value: {
        operator: 'equals',
        value: 10,
        property_meta: {
          id: 'cv_total',
          type: 'computed',
          result_type: 'number'
        }
      }
    }

    expect(conditionsMet(conditions, { cv_total: 10 })).toBe(true)
    expect(conditionsMet(conditions, { cv_total: 5 })).toBe(false)
  })

  it('evaluates numeric computed variable comparisons', () => {
    const conditions = {
      operatorIdentifier: undefined,
      value: {
        operator: 'greater_than',
        value: 10,
        property_meta: {
          id: 'cv_total',
          type: 'computed',
          result_type: 'number'
        }
      }
    }

    expect(conditionsMet(conditions, { cv_total: 12 })).toBe(true)
    expect(conditionsMet(conditions, { cv_total: 10 })).toBe(false)
  })

  it('evaluates string computed variable conditions', () => {
    const conditions = {
      operatorIdentifier: undefined,
      value: {
        operator: 'contains',
        value: 'VIP',
        property_meta: {
          id: 'cv_label',
          type: 'computed',
          result_type: 'string'
        }
      }
    }

    expect(conditionsMet(conditions, { cv_label: 'VIP customer' })).toBe(true)
    expect(conditionsMet(conditions, { cv_label: 'Standard customer' })).toBe(false)
  })
})

describe('FormLogicConditionChecker mention values', () => {
  const mentionHtml = (fieldId: string, fieldName: string, fallback = '') => {
    return `<span mention="true" mention-field-id="${fieldId}" mention-field-name="${fieldName}" mention-fallback="${fallback}">@${fieldName}</span>`
  }

  it('resolves a single bare mention without DOMParser', () => {
    const conditions = {
      value: {
        operator: 'equals',
        value: mentionHtml('other_field', 'Other Field'),
        property_meta: {
          id: 'text_field',
          type: 'text'
        }
      }
    }

    expect(conditionsMet(conditions, {
      text_field: 'hello',
      other_field: 'hello'
    })).toBe(true)
  })

  it('preserves raw numeric values for single bare mentions', () => {
    const conditions = {
      value: {
        operator: 'greater_than',
        value: mentionHtml('threshold_field', 'Threshold'),
        property_meta: {
          id: 'number_field',
          type: 'number'
        }
      }
    }

    expect(conditionsMet(conditions, {
      number_field: 50,
      threshold_field: 40
    })).toBe(true)

    expect(conditionsMet(conditions, {
      number_field: 30,
      threshold_field: 40
    })).toBe(false)
  })

  it('resolves mixed mention content to plain text without DOMParser', () => {
    const conditions = {
      value: {
        operator: 'equals',
        value: `Hello ${mentionHtml('name_field', 'Name')}`,
        property_meta: {
          id: 'text_field',
          type: 'text'
        }
      }
    }

    expect(conditionsMet(conditions, {
      text_field: 'Hello Alice',
      name_field: 'Alice'
    })).toBe(true)
  })
})

describe('FormLogicConditionChecker half-configured conditions', () => {
  const halfConfigured = {
    identifier: 'end_time',
    value: {
      operator: 'before',
      property_meta: { id: 'end_time', type: 'date' }
    }
  }

  it('reports a condition with no value as incomplete', () => {
    expect(hasCompleteConditions({
      operatorIdentifier: 'and',
      children: [halfConfigured]
    })).toBe(false)
  })

  it('reports operators that legitimately carry no value as complete', () => {
    expect(hasCompleteConditions({
      operatorIdentifier: 'and',
      children: [{
        identifier: 'note',
        value: {
          operator: 'is_empty',
          property_meta: { id: 'note', type: 'text' }
        }
      }]
    })).toBe(true)
  })

  it('treats a fully incomplete tree as not met', () => {
    expect(conditionsMet({
      operatorIdentifier: 'and',
      children: [halfConfigured]
    }, { end_time: '07:36' })).toBe(false)
  })

  it('ignores a half-configured sibling inside an AND group', () => {
    const conditions = {
      operatorIdentifier: 'and',
      children: [
        {
          identifier: 'start_time',
          value: {
            operator: 'before',
            value: '2026-01-02',
            property_meta: { id: 'start_time', type: 'date' }
          }
        },
        halfConfigured
      ]
    }

    expect(conditionsMet(conditions, { start_time: '2026-01-01' })).toBe(true)
    expect(conditionsMet(conditions, { start_time: '2026-02-01' })).toBe(false)
  })

  it('ignores a half-configured sibling inside an OR group', () => {
    const conditions = {
      operatorIdentifier: 'or',
      children: [
        {
          identifier: 'name',
          value: {
            operator: 'equals',
            value: 'ok',
            property_meta: { id: 'name', type: 'text' }
          }
        },
        {
          identifier: 'other',
          value: {
            operator: 'equals',
            value: null,
            property_meta: { id: 'other', type: 'text' }
          }
        }
      ]
    }

    expect(conditionsMet(conditions, { name: 'ok' })).toBe(true)
    expect(conditionsMet(conditions, { name: 'nope', other: null })).toBe(false)
  })

  it('keeps unmapped legacy operators enforceable', () => {
    const conditions = {
      operatorIdentifier: 'and',
      children: [{
        identifier: 'agree',
        value: {
          operator: 'equals',
          property_meta: { id: 'agree', type: 'checkbox' }
        }
      }]
    }

    expect(hasCompleteConditions(conditions)).toBe(true)
    expect(conditionsMet(conditions, { agree: true })).toBe(true)
  })

  it('still throws on an unknown group operator', () => {
    expect(() => conditionsMet({
      operatorIdentifier: 'invalid',
      children: []
    }, {})).toThrow()
  })
})

describe('FormLogicConditionChecker hasIncompleteConditions', () => {
  const completeRow = {
    identifier: 'end_time',
    value: {
      operator: 'before',
      property_meta: { id: 'end_time', type: 'date' },
      value: '2026-01-01'
    }
  }

  const rowMissingValue = {
    identifier: 'end_time',
    value: {
      operator: 'before',
      property_meta: { id: 'end_time', type: 'date' }
    }
  }

  it('reports nothing wrong with a fully configured rule', () => {
    expect(hasIncompleteConditions({
      operatorIdentifier: 'and',
      children: [completeRow]
    })).toBe(false)
  })

  it('flags a row whose value was never filled in', () => {
    expect(hasIncompleteConditions({
      operatorIdentifier: 'and',
      children: [rowMissingValue]
    })).toBe(true)
  })

  it('flags an unfinished row even when a sibling is complete', () => {
    const conditions = {
      operatorIdentifier: 'and',
      children: [completeRow, rowMissingValue]
    }

    // The rule still runs (the finished half is enforceable), which is exactly
    // why the author has to be told about the half that silently does not.
    expect(hasCompleteConditions(conditions)).toBe(true)
    expect(hasIncompleteConditions(conditions)).toBe(true)
  })

  it('looks inside nested groups', () => {
    expect(hasIncompleteConditions({
      operatorIdentifier: 'and',
      children: [
        completeRow,
        { operatorIdentifier: 'or', children: [completeRow, rowMissingValue] }
      ]
    })).toBe(true)
  })

  it('does not flag an operator that takes no value', () => {
    expect(hasIncompleteConditions({
      operatorIdentifier: 'and',
      children: [{
        identifier: 'email',
        value: {
          operator: 'is_empty',
          property_meta: { id: 'email', type: 'email' },
          value: true
        }
      }]
    })).toBe(false)
  })

  it('treats an empty rule set as nothing to warn about', () => {
    expect(hasIncompleteConditions({ operatorIdentifier: 'and', children: [] })).toBe(false)
    expect(hasIncompleteConditions(null)).toBe(false)
    expect(hasIncompleteConditions(undefined)).toBe(false)
  })
})

describe('FormLogicConditionChecker date field references', () => {
  // Exactly what `buildFieldReferenceValue()` writes into the condition.
  const fieldReference = (fieldId: string, fieldName: string) =>
    `<span mention="true" mention-field-id="${fieldId}" mention-field-name="${fieldName}"`
    + ` mention-fallback="" contenteditable="false" class="mention-item">${fieldName}</span>`

  const dateCondition = (operator: string, targetId: string) => ({
    value: {
      operator,
      value: fieldReference(targetId, 'Reference'),
      property_meta: { id: 'end', type: 'date' }
    }
  })

  it('compares two ISO datetimes with before', () => {
    const conditions = dateCondition('before', 'start')

    expect(conditionsMet(conditions, {
      end: '2026-08-01T09:00:00+03:00',
      start: '2026-08-01T17:00:00+03:00'
    })).toBe(true)

    expect(conditionsMet(conditions, {
      end: '2026-08-01T18:00:00+03:00',
      start: '2026-08-01T17:00:00+03:00'
    })).toBe(false)
  })

  it('compares two ISO datetimes with after', () => {
    const conditions = dateCondition('after', 'start')

    expect(conditionsMet(conditions, {
      end: '2026-08-02T09:00:00+03:00',
      start: '2026-08-01T17:00:00+03:00'
    })).toBe(true)

    expect(conditionsMet(conditions, {
      end: '2026-08-01T09:00:00+03:00',
      start: '2026-08-01T17:00:00+03:00'
    })).toBe(false)
  })

  it('treats an equal instant as not before but on_or_before', () => {
    const sameInstant = {
      end: '2026-08-01T17:00:00+03:00',
      start: '2026-08-01T17:00:00+03:00'
    }

    expect(conditionsMet(dateCondition('before', 'start'), sameInstant)).toBe(false)
    expect(conditionsMet(dateCondition('on_or_before', 'start'), sameInstant)).toBe(true)
    expect(conditionsMet(dateCondition('on_or_after', 'start'), sameInstant)).toBe(true)
  })

  // The screenshot's rule: two hours-only fields storing `HH:mm`.
  it('compares two hours-only answers', () => {
    expect(conditionsMet(dateCondition('before', 'start'), {
      end: '09:30',
      start: '17:00'
    })).toBe(true)

    expect(conditionsMet(dateCondition('after', 'start'), {
      end: '17:00',
      start: '09:30'
    })).toBe(true)

    expect(conditionsMet(dateCondition('after', 'start'), {
      end: '09:30',
      start: '17:00'
    })).toBe(false)
  })

  it('is simply not met when the referenced field has no answer', () => {
    // `checkBefore` and friends are a raw `value && fieldValue && …` chain, so
    // an unresolved reference short-circuits to the falsy `null` rather than
    // `false`. Every caller tests truthiness, and PHP's `: bool` return type
    // narrows it to `false` server-side.
    expect(conditionsMet(dateCondition('before', 'start'), { end: '09:30' })).toBeFalsy()
    expect(conditionsMet(dateCondition('after', 'start'), { end: '09:30' })).toBeFalsy()
    expect(conditionsMet(dateCondition('before', 'deleted_field'), {
      end: '09:30',
      start: '17:00'
    })).toBeFalsy()
  })

  it('does not report two different dates in the same year as equal', () => {
    // `parseFloat('2026-08-01T…')` is 2026, so a lenient numeric comparison used
    // to make every date in a year equal to every other. PHP never agreed.
    expect(conditionsMet(dateCondition('equals', 'start'), {
      end: '2026-08-01T09:00:00+03:00',
      start: '2026-11-27T17:00:00+03:00'
    })).toBe(false)

    expect(conditionsMet(dateCondition('equals', 'start'), {
      end: '2026-08-01T09:00:00+03:00',
      start: '2026-08-01T09:00:00+03:00'
    })).toBe(true)
  })

  it('does not report two different times in the same hour as equal', () => {
    expect(conditionsMet(dateCondition('equals', 'start'), {
      end: '09:30',
      start: '09:45'
    })).toBe(false)

    expect(conditionsMet(dateCondition('equals', 'start'), {
      end: '09:30',
      start: '09:30'
    })).toBe(true)
  })

  it('does not report two empty fields as equal', () => {
    // The referenced field has no answer, so the value resolves to null. PHP
    // opens `checkEquals` with `isset()`, which is false for null, so it
    // answers false; JS compared `null === null` and answered true, failing an
    // untouched form against its own rule. Verified against real PHP 8.3.
    expect(conditionsMet(dateCondition('equals', 'start'), {
      end: null,
      start: null
    })).toBe(false)

    expect(conditionsMet(dateCondition('equals', 'start'), {})).toBe(false)
  })

  it('flips does_not_equal with it, as both engines do', () => {
    // `date` has no `does_not_equal`, so this is checked on the text path,
    // where both engines return `!checkEquals(...)`.
    const textReference = {
      value: {
        operator: 'does_not_equal',
        value: fieldReference('start', 'Reference'),
        property_meta: { id: 'end', type: 'text' }
      }
    }

    expect(conditionsMet(textReference, { end: null, start: null })).toBe(true)
    expect(conditionsMet(textReference, { end: 'a', start: 'a' })).toBe(false)
  })

  it('still compares falsy-but-set values, exactly as isset() does', () => {
    // `isset` is false only for null. `0` and `''` must still compare, so the
    // guard cannot be a plain truthiness test.
    const literal = (value: unknown, id: string, type: string) => ({
      value: { operator: 'equals', value, property_meta: { id, type } }
    })

    expect(conditionsMet(literal(0, 'count', 'number'), { count: 0 })).toBe(true)
    expect(conditionsMet(literal('', 'note', 'text'), { note: '' })).toBe(true)
    expect(conditionsMet(literal(null, 'note', 'text'), { note: null })).toBe(false)
  })

  it('still compares numeric answers loosely across types', () => {
    const conditions = {
      value: {
        operator: 'equals',
        value: '10',
        property_meta: { id: 'count', type: 'number' }
      }
    }

    expect(conditionsMet(conditions, { count: 10 })).toBe(true)
    expect(conditionsMet(conditions, { count: 11 })).toBe(false)
  })

  // Each of these is what PHP's `is_numeric()` says, so the browser and the
  // server reach the same verdict on the same answer.
  it.each([
    ['10', 10, true],
    ['10', '10', true],
    [' 10 ', 10, true],
    ['1e2', 100, true],
    ['.5', 0.5, true],
    ['10', '10 apples', false],
    ['26', '0x1A', false],
    ['2026-08-01T09:00:00+03:00', '2026-11-27T17:00:00+03:00', false],
    ['09:30', '09:45', false],
  ])('equals(%s, %s) is %s, matching is_numeric', (conditionValue, answer, expected) => {
    const conditions = {
      value: {
        operator: 'equals',
        value: conditionValue,
        property_meta: { id: 'field', type: 'text' }
      }
    }

    expect(conditionsMet(conditions, { field: answer })).toBe(expected)
  })
})

/**
 * The two condition engines are explicit mirrors of one another — this file's
 * module says so at the top ("Keep in sync with `FormLogicConditionChecker`").
 * Where they disagree, the browser shows or hides a block the server then
 * judges differently: a field the respondent never saw is still required, or
 * one they filled in is discarded, with nothing on screen either way.
 */
describe('multi_select "contains" against an answer that is not an array', () => {
  const contains = (value: unknown) => ({
    operatorIdentifier: undefined,
    value: {
      operator: 'contains',
      value,
      property_meta: { id: 'topics', type: 'multi_select' },
    },
  })

  it('compares a bare answer for equality, as the server does', () => {
    // A URL prefill, a restored draft, or a field switched over from
    // single-select all deliver a bare value. `String.includes` made "Blue"
    // match "Blue-Green" here while the server's `checkEquals` said no.
    expect(conditionsMet(contains('Blue'), { topics: 'Blue-Green' })).toBe(false)
    expect(conditionsMet(contains('Blue'), { topics: 'Blue' })).toBe(true)
    expect(conditionsMet(contains('Blue'), { topics: 'Red' })).toBe(false)
  })

  it('does not throw on a non-string answer', () => {
    // `fieldValue.includes` is not a function on a number, and this runs while
    // the form is being rendered.
    expect(() => conditionsMet(contains('5'), { topics: 5 })).not.toThrow()
    expect(conditionsMet(contains(5), { topics: 5 })).toBe(true)
  })

  it('still matches normally when the answer is an array', () => {
    expect(conditionsMet(contains('Blue'), { topics: ['Blue', 'Red'] })).toBe(true)
    expect(conditionsMet(contains('Green'), { topics: ['Blue', 'Red'] })).toBe(false)
  })
})

/**
 * Every comparator open_filters.json maps for a field type is offered in the
 * condition editor. These had no case in the engine, so they fell through to
 * `false`: "date is not empty" never fired, "does not match" was false for
 * every answer, and every condition on a rich-text or barcode field was dead.
 * Mirrored in api/tests/Unit/Service/Forms/FormLogicConditionCheckerTest.php.
 */
describe('comparators the editor offers but the engine did not route', () => {
  const condition = (type: string, operator: string, value: unknown = true) => ({
    operatorIdentifier: undefined,
    value: { operator, value, property_meta: { id: 'field', type } },
  })

  it('evaluates is_not_empty and the regex operators on a date field', () => {
    expect(conditionsMet(condition('date', 'is_not_empty'), { field: '2026-10-09' })).toBe(true)
    expect(conditionsMet(condition('date', 'is_not_empty'), { field: null })).toBe(false)
    expect(conditionsMet(condition('date', 'is_not_empty'), { field: ['2026-10-01', '2026-10-05'] })).toBe(true)
    expect(conditionsMet(condition('date', 'is_not_empty'), { field: [] })).toBe(false)

    expect(conditionsMet(condition('date', 'matches_regex', '^2026-10'), { field: '2026-10-09' })).toBe(true)
    expect(conditionsMet(condition('date', 'matches_regex', '^2025-'), { field: '2026-10-09' })).toBe(false)
    expect(conditionsMet(condition('date', 'does_not_match_regex', '^2025-'), { field: '2026-10-09' })).toBe(true)
    expect(conditionsMet(condition('date', 'does_not_match_regex', '^2026-10'), { field: '2026-10-09' })).toBe(false)
  })

  it.each([
    ['rich_text', '<p>מק"ט 7290001</p>'],
    ['barcode', '7290001234567'],
  ])('evaluates text operators on a %s field', (type, answer) => {
    expect(conditionsMet(condition(type, 'is_not_empty'), { field: answer })).toBe(true)
    expect(conditionsMet(condition(type, 'is_empty'), { field: answer })).toBe(false)
    expect(conditionsMet(condition(type, 'is_empty'), { field: null })).toBe(true)
    expect(conditionsMet(condition(type, 'equals', answer), { field: answer })).toBe(true)
    expect(conditionsMet(condition(type, 'does_not_equal', answer), { field: answer })).toBe(false)
    expect(conditionsMet(condition(type, 'contains', '729'), { field: answer })).toBe(true)
    expect(conditionsMet(condition(type, 'does_not_contain', '729'), { field: answer })).toBe(false)
  })
})

/**
 * Relative date operators compare calendar days on the respondent's clock:
 * the leading `YYYY-MM-DD` of the answer against today at the answer's own
 * offset, as the server does. Comparing instants against `new Date()` made
 * `next_week` drop today once the clock passed midnight and pushed a with-time
 * answer out of a range's last day, while the server — reading the same answer
 * on its UTC clock — was a day out the other way. The server's half of the
 * table is in api/tests/Unit/Service/Forms/FormLogicConditionCheckerTest.php;
 * keep the two in step.
 */
describe('relative date operators on the respondent\'s clock', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  const evaluate = (now: string, operator: string, days: string | null, answer: unknown) => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(now))
    return conditionsMet({
      operatorIdentifier: undefined,
      value: { operator, value: days ?? '{}', property_meta: { id: 'date_field', type: 'date' } },
    }, { date_field: answer })
  }

  it.each([
    // 10:00 in Jerusalem on 9 October.
    ['a week ago is in the past week', '2026-10-09T07:00:00Z', 'past_week', null, '2026-10-02T00:00:00+03:00', true],
    ['tomorrow is not in the past week', '2026-10-09T07:00:00Z', 'past_week', null, '2026-10-10T00:00:00+03:00', false],
    ['today is in the next week', '2026-10-09T07:00:00Z', 'next_week', null, '2026-10-09T00:00:00+03:00', true],
    ['a week ahead is in the next week', '2026-10-09T07:00:00Z', 'next_week', null, '2026-10-16T00:00:00+03:00', true],
    ['eight days ahead is not in the next week', '2026-10-09T07:00:00Z', 'next_week', null, '2026-10-17T00:00:00+03:00', false],
    ['seven days ago is within the past 7 days', '2026-10-09T07:00:00Z', 'within_past_x_days', '7', '2026-10-02T00:00:00+03:00', true],
    ['tomorrow is not within the past 7 days', '2026-10-09T07:00:00Z', 'within_past_x_days', '7', '2026-10-10T00:00:00+03:00', false],
    ['today is within the next 7 days', '2026-10-09T07:00:00Z', 'within_next_x_days', '7', '2026-10-09T00:00:00+03:00', true],
    ['the evening of the last day is within the next 7 days', '2026-10-09T07:00:00Z', 'within_next_x_days', '7', '2026-10-16T18:30:00+03:00', true],
    ['eight days ahead is not within the next 7 days', '2026-10-09T07:00:00Z', 'within_next_x_days', '7', '2026-10-17T00:00:00+03:00', false],
    ['seven days ago is at least 7 days ago', '2026-10-09T07:00:00Z', 'at_least_x_days_ago', '7', '2026-10-02T00:00:00+03:00', true],
    ['six days ago is not at least 7 days ago', '2026-10-09T07:00:00Z', 'at_least_x_days_ago', '7', '2026-10-03T00:00:00+03:00', false],
    ['seven days ahead is at least 7 days from now', '2026-10-09T07:00:00Z', 'at_least_x_days_from_now', '7', '2026-10-16T00:00:00+03:00', true],
    ['six days ahead is not at least 7 days from now', '2026-10-09T07:00:00Z', 'at_least_x_days_from_now', '7', '2026-10-15T00:00:00+03:00', false],
    ['zero days is today', '2026-10-09T07:00:00Z', 'within_past_x_days', '0', '2026-10-09T00:00:00+03:00', true],
    // 00:30 on 9 October in Jerusalem, still 8 October in UTC.
    ['today starts at the respondent\'s midnight', '2026-10-08T21:30:00Z', 'within_next_x_days', '0', '2026-10-09T00:00:00+03:00', true],
    ['an answer without an offset is a bare calendar day', '2026-10-09T07:00:00Z', 'within_past_x_days', '7', '2026-10-02', true],
  ])('%s', (_label, now, operator, days, answer, expected) => {
    expect(evaluate(now, operator, days, answer)).toBe(expected)
  })

  it.each([
    ['past_week', '{}'],
    ['next_month', '{}'],
    ['within_next_x_days', '7'],
    ['at_least_x_days_ago', '7'],
  ])('matches no %s on a date range', (operator, days) => {
    expect(evaluate('2026-10-09T07:00:00Z', operator, days, ['2026-10-09T00:00:00+03:00', '2026-10-10T00:00:00+03:00'])).toBe(false)
  })
})
