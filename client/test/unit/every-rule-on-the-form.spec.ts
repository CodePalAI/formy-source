import { describe, it, expect } from 'vitest'
import {
  collectFormLogic,
  conditionFieldIds,
  formHasLogic,
  PROBLEM_DELETED_FIELD,
  PROBLEM_INCOMPLETE,
  PROBLEM_NO_OUTCOME,
  PROBLEM_SELF_REFERENCE,
  PROBLEM_SKIP_BACKWARDS,
  PROBLEM_SKIP_TARGET_GONE,
  PROBLEM_SOURCE_AFTER,
} from '../../lib/forms/logicOverview.js'

/**
 * The overview's whole value is that it tells the author something they could
 * not see by re-reading their own rules. So what is tested here is not that the
 * list renders — it is that each of the silent failures is actually caught, and
 * that a correct rule is not accused of anything.
 */

// The translator is the identity on the key, plus its arguments, so a test can
// assert which sentence was chosen without depending on the Hebrew copy.
const translate = (key: string, named: Record<string, unknown> = {}) =>
  Object.keys(named).length ? `${key}:${JSON.stringify(named)}` : key

const equals = (fieldId: string, value: unknown) => ({
  operatorIdentifier: 'and',
  children: [
    {
      identifier: fieldId,
      value: {
        operator: 'equals',
        property_meta: { id: fieldId, type: 'text' },
        value,
      },
    },
  ],
})

const field = (id: string, overrides: Record<string, unknown> = {}) => ({
  id,
  name: id,
  type: 'text',
  ...overrides,
})

const withLogic = (
  id: string,
  conditions: unknown,
  actions: string[],
  overrides: Record<string, unknown> = {},
) => {
  const { logic = {}, ...rest } = overrides as { logic?: Record<string, unknown> }
  return field(id, { ...rest, logic: { conditions, actions, ...logic } })
}

const codes = (rule: { problems: Array<{ code: string }> }) => rule.problems.map((p) => p.code)

// Author content dropped into a Hebrew sentence is wrapped in a first-strong
// isolate so a Latin name does not reorder the words around it.
const iso = (value: string) => `\u2068${value}\u2069`

describe('conditionFieldIds', () => {
  it('finds nothing in an empty tree', () => {
    expect(conditionFieldIds(null)).toEqual([])
  })

  it('collects ids across nested groups without repeating one', () => {
    const tree = {
      operatorIdentifier: 'and',
      children: [
        equals('a', '1'),
        {
          operatorIdentifier: 'or',
          children: [equals('b', '2'), equals('a', '3')],
        },
      ],
    }

    expect(conditionFieldIds(tree)).toEqual(['a', 'b'])
  })
})

describe('collectFormLogic', () => {
  it('returns nothing for a form with no rules', () => {
    const result = collectFormLogic({ properties: [field('a'), field('b')] }, translate)

    expect(result.rules).toEqual([])
    expect(result.conditionFields).toEqual([])
    expect(result.problemCount).toBe(0)
  })

  it('lists one rule per field that carries actions, in form order', () => {
    const result = collectFormLogic({
      properties: [
        field('first'),
        withLogic('second', equals('first', 'yes'), ['hide-block']),
        field('third'),
        withLogic('fourth', equals('first', 'no'), ['require-answer']),
      ],
    }, translate)

    expect(result.rules.map((rule) => rule.fieldId)).toEqual(['second', 'fourth'])
  })

  it('offers only the fields the rules actually read as trial answers', () => {
    const result = collectFormLogic({
      properties: [
        field('asked'),
        field('never_read'),
        withLogic('target', equals('asked', 'yes'), ['hide-block']),
      ],
    }, translate)

    expect(result.conditionFields.map((property) => property.id)).toEqual(['asked'])
  })

  it('leaves layout blocks out of the trial answers', () => {
    const result = collectFormLogic({
      properties: [
        field('divider', { type: 'nf-divider' }),
        withLogic('target', equals('divider', 'yes'), ['hide-block']),
      ],
    }, translate)

    expect(result.conditionFields).toEqual([])
  })

  it('names the action in words rather than reprinting the stored value', () => {
    const result = collectFormLogic({
      properties: [
        field('asked'),
        withLogic('target', equals('asked', 'yes'), ['hide-block']),
      ],
    }, translate)

    expect(result.rules[0].actions).toEqual([
      { tone: 'hide', text: 'form_logic.actions.hide_block' },
    ])
  })

  it('tells requiring an answer apart from making one optional', () => {
    const result = collectFormLogic({
      properties: [
        field('asked'),
        withLogic('a', equals('asked', 'yes'), ['require-answer']),
        withLogic('b', equals('asked', 'yes'), ['make-it-optional']),
      ],
    }, translate)

    expect(result.rules[0].actions[0].tone).toBe('require')
    expect(result.rules[1].actions[0].tone).toBe('optional')
  })

  it('ignores an action it does not recognise instead of printing a missing key', () => {
    const result = collectFormLogic({
      properties: [
        field('asked'),
        withLogic('target', equals('asked', 'yes'), ['hide-block', 'invented-action']),
      ],
    }, translate)

    expect(result.rules[0].actions).toHaveLength(1)
  })
})

describe('the problems an author cannot see', () => {
  it('flags a condition that reads a field which no longer exists', () => {
    const result = collectFormLogic({
      properties: [withLogic('target', equals('deleted', 'yes'), ['hide-block'])],
    }, translate)

    expect(codes(result.rules[0])).toContain(PROBLEM_DELETED_FIELD)
  })

  it('flags a rule whose condition reads the field it controls', () => {
    const result = collectFormLogic({
      properties: [withLogic('target', equals('target', 'yes'), ['hide-block'])],
    }, translate)

    expect(codes(result.rules[0])).toContain(PROBLEM_SELF_REFERENCE)
  })

  it('flags a condition whose source is asked later in the form', () => {
    const result = collectFormLogic({
      properties: [
        withLogic('target', equals('later', 'yes'), ['hide-block']),
        field('later'),
      ],
    }, translate)

    const problem = result.rules[0].problems.find((p) => p.code === PROBLEM_SOURCE_AFTER)
    expect(problem).toBeTruthy()
    expect(problem?.fieldName).toBe('later')
  })

  it('does not flag a source asked earlier', () => {
    const result = collectFormLogic({
      properties: [
        field('earlier'),
        withLogic('target', equals('earlier', 'yes'), ['hide-block']),
      ],
    }, translate)

    expect(result.rules[0].problems).toEqual([])
  })

  it('flags a condition left without a value', () => {
    const incomplete = {
      operatorIdentifier: 'and',
      children: [
        {
          identifier: 'asked',
          value: { property_meta: { id: 'asked', type: 'text' } },
        },
      ],
    }

    const result = collectFormLogic({
      properties: [field('asked'), withLogic('target', incomplete, ['hide-block'])],
    }, translate)

    expect(codes(result.rules[0])).toContain(PROBLEM_INCOMPLETE)
  })

  it('counts every problem across every rule', () => {
    const result = collectFormLogic({
      properties: [
        withLogic('a', equals('gone', 'yes'), ['hide-block']),
        withLogic('b', equals('b', 'yes'), ['hide-block']),
      ],
    }, translate)

    expect(result.problemCount).toBe(2)
  })
})

describe('a page break that branches', () => {
  const pageBreak = (id: string, conditions: unknown, skipTo: string | null) =>
    withLogic(id, conditions, ['skip-to-page'], {
      type: 'nf-page-break',
      logic: { skipTo },
    })

  it('names the page it skips to', () => {
    const result = collectFormLogic({
      properties: [
        field('asked'),
        pageBreak('break-1', equals('asked', 'yes'), 'break-2'),
        field('second-page'),
        field('break-2', { type: 'nf-page-break' }),
        field('third-page'),
      ],
    }, translate)

    expect(result.rules[0].actions[0].text).toBe(
      `editor.logic_overview.action_skip_to:${JSON.stringify({
        page: iso(`editor.logic.skip_target_named:${JSON.stringify({ number: 3, name: 'third-page' })}`),
      })}`,
    )
  })

  it('flags a skip whose destination was deleted', () => {
    const result = collectFormLogic({
      properties: [
        field('asked'),
        pageBreak('break-1', equals('asked', 'yes'), 'break-gone'),
        field('second-page'),
      ],
    }, translate)

    expect(codes(result.rules[0])).toContain(PROBLEM_SKIP_TARGET_GONE)
  })

  it('flags a skip that leads backwards', () => {
    const result = collectFormLogic({
      properties: [
        field('asked'),
        field('break-1', { type: 'nf-page-break' }),
        field('second-page'),
        pageBreak('break-2', equals('asked', 'yes'), 'break-1'),
        field('third-page'),
      ],
    }, translate)

    expect(codes(result.rules[0])).toContain(PROBLEM_SKIP_BACKWARDS)
  })

  it('does not flag a skip that moves forward', () => {
    const result = collectFormLogic({
      properties: [
        field('asked'),
        pageBreak('break-1', equals('asked', 'yes'), 'break-2'),
        field('second-page'),
        field('break-2', { type: 'nf-page-break' }),
        field('third-page'),
      ],
    }, translate)

    expect(result.rules[0].problems).toEqual([])
  })
})

describe('a rule that fills in a value', () => {
  it('says which field the value is copied from', () => {
    const result = collectFormLogic({
      properties: [
        field('billing'),
        withLogic('shipping', equals('billing', 'same'), ['set-value'], {
          logic: { setValue: { source: 'field', fieldId: 'billing' } },
        }),
      ],
    }, translate)

    expect(result.rules[0].actions[0].text).toBe(
      `editor.logic_overview.action_set_value_field:${JSON.stringify({ source: iso('billing') })}`,
    )
  })

  it('says which fixed value is written', () => {
    const result = collectFormLogic({
      properties: [
        field('source'),
        withLogic('tag', equals('source', 'yes'), ['set-value'], {
          logic: { setValue: { source: 'literal', value: 'urgent' } },
        }),
      ],
    }, translate)

    expect(result.rules[0].actions[0].text).toBe(
      `editor.logic_overview.action_set_value_literal:${JSON.stringify({ value: iso('urgent') })}`,
    )
  })
})

describe('conditional endings', () => {
  const form = (rules: unknown[]) => ({
    properties: [field('answer')],
    ending_rules: rules,
  })

  it('lists an ending after the field rules', () => {
    const result = collectFormLogic({
      properties: [
        field('answer'),
        withLogic('target', equals('answer', 'yes'), ['hide-block']),
      ],
      ending_rules: [
        { action: 'message', submitted_text: '<p>thanks</p>', conditions: equals('answer', 'yes') },
      ],
    }, translate)

    expect(result.rules.map((rule) => rule.source)).toEqual(['field', 'ending'])
  })

  it('flags an ending with no message', () => {
    const result = collectFormLogic(
      form([{ action: 'message', submitted_text: '   ', conditions: equals('answer', 'yes') }]),
      translate,
    )

    expect(codes(result.rules[0])).toContain(PROBLEM_NO_OUTCOME)
  })

  it('flags an ending with no redirect url', () => {
    const result = collectFormLogic(
      form([{ action: 'redirect', redirect_url: '', conditions: equals('answer', 'yes') }]),
      translate,
    )

    expect(codes(result.rules[0])).toContain(PROBLEM_NO_OUTCOME)
  })

  it('does not accuse an ending of reading a field asked too late', () => {
    const result = collectFormLogic(
      form([{ action: 'message', submitted_text: 'x', conditions: equals('answer', 'yes') }]),
      translate,
    )

    expect(result.rules[0].problems).toEqual([])
  })
})

describe('formHasLogic', () => {
  it('is false for a form with no rules', () => {
    expect(formHasLogic({ properties: [field('a')] })).toBe(false)
  })

  it('is false for a form with an empty action list', () => {
    expect(formHasLogic({ properties: [field('a', { logic: { actions: [] } })] })).toBe(false)
  })

  it('is true once a field carries an action', () => {
    expect(formHasLogic({
      properties: [withLogic('a', equals('b', 'y'), ['hide-block'])],
    })).toBe(true)
  })

  it('is true for a form whose only logic is a conditional ending', () => {
    expect(formHasLogic({
      properties: [field('a')],
      ending_rules: [{ action: 'message', submitted_text: 'x' }],
    })).toBe(true)
  })

  it('survives a form with nothing on it', () => {
    expect(formHasLogic(null)).toBe(false)
    expect(formHasLogic({})).toBe(false)
  })
})

/**
 * The editor already lets an author copy one rule onto several fields at once,
 * which is how "show these four business questions for a company" actually gets
 * built. Listed one card per field, that is four cards the author has to read in
 * full to confirm they are identical — and the one time it matters is the one
 * time they are not, because a copy was edited later.
 */
describe('a rule copied onto several fields', () => {
  const showFor = (id: string, name: string) => ({
    id,
    name,
    type: 'text',
    logic: { conditions: equals('customer-type', 'business'), actions: ['show-block'] },
  })

  it('collapses into one entry naming every field it governs', () => {
    const result = collectFormLogic({
      properties: [
        { id: 'customer-type', name: 'customer type', type: 'text' },
        showFor('vat', 'VAT number'),
        showFor('company', 'company name'),
        showFor('invoice', 'invoice address'),
      ],
    }, translate)

    expect(result.rules).toHaveLength(1)
    expect(result.rules[0].fields.map((field: { name: string }) => field.name))
      .toEqual(['VAT number', 'company name', 'invoice address'])
  })

  it('splits a copy that was edited later back out, so the difference is visible', () => {
    const result = collectFormLogic({
      properties: [
        { id: 'customer-type', name: 'customer type', type: 'text' },
        showFor('vat', 'VAT number'),
        showFor('company', 'company name'),
        {
          id: 'invoice',
          name: 'invoice address',
          type: 'text',
          logic: { conditions: equals('customer-type', 'reseller'), actions: ['show-block'] },
        },
      ],
    }, translate)

    expect(result.rules).toHaveLength(2)
    expect(result.rules[0].fields).toHaveLength(2)
    expect(result.rules[1].fields.map((field: { name: string }) => field.name)).toEqual(['invoice address'])
  })

  it('keeps rules apart when they do the same kind of thing to different ends', () => {
    const result = collectFormLogic({
      properties: [
        { id: 'customer-type', name: 'customer type', type: 'text' },
        showFor('vat', 'VAT number'),
        {
          id: 'company',
          name: 'company name',
          type: 'text',
          logic: { conditions: equals('customer-type', 'business'), actions: ['hide-block'] },
        },
      ],
    }, translate)

    expect(result.rules).toHaveLength(2)
  })

  it('states a shared problem once rather than once per copy', () => {
    const broken = (id: string, name: string) => ({
      id,
      name,
      type: 'text',
      logic: { conditions: equals('deleted-field', 'business'), actions: ['show-block'] },
    })

    const result = collectFormLogic({
      properties: [broken('vat', 'VAT number'), broken('company', 'company name')],
    }, translate)

    expect(result.rules).toHaveLength(1)
    expect(codes(result.rules[0])).toEqual([PROBLEM_DELETED_FIELD])
    expect(result.problemCount).toBe(1)
  })

  it('still reports a problem that only one of the copies has', () => {
    const result = collectFormLogic({
      properties: [
        // The rule got copied onto the very field it tests, which is a problem
        // for this copy and for no other.
        showFor('customer-type', 'customer type'),
        showFor('vat', 'VAT number'),
      ],
    }, translate)

    expect(result.rules).toHaveLength(1)
    expect(result.rules[0].fields).toHaveLength(2)
    expect(codes(result.rules[0])).toContain(PROBLEM_SELF_REFERENCE)
  })

  it('never groups conditional endings, which are ordered and not interchangeable', () => {
    const result = collectFormLogic({
      properties: [{ id: 'reason', name: 'reason', type: 'text' }],
      ending_rules: [
        { _key: 'a', conditions: equals('reason', 'quote'), action: 'message', submitted_text: 'thanks' },
        { _key: 'b', conditions: equals('reason', 'quote'), action: 'message', submitted_text: 'thanks' },
      ],
    }, translate)

    expect(result.rules).toHaveLength(2)
  })
})
