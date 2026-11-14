import { describe, it, expect } from 'vitest'
import ComputedFieldOptions from '~/components/open/forms/fields/components/ComputedFieldOptions.vue'

/**
 * The number-mode authoring aids — the reference picker, the score-sum shortcut
 * and the warnings — are the only thing standing between an author and a
 * formula full of raw UUIDs that silently evaluates to nothing. They are
 * exercised here through the component's own computed getters and methods
 * rather than a full mount, which would need the whole editor's global
 * component registry.
 *
 * The guided builder and the result-band ladder are pure modules of their own
 * (`formulaBuilder.js`, `scoreBands.js`) and are covered by their own suites;
 * what stays here is what the panel itself decides.
 */

const COMPUTED_ID = 'computed-uuid'
const QTY_ID = '0f7c2f1e-1111-4a1b-9c3d-000000000001'
const PRICE_ID = '0f7c2f1e-2222-4a1b-9c3d-000000000002'

type ComputedDefinition =
  | ((this: Record<string, unknown>) => unknown)
  | { get: (this: Record<string, unknown>) => unknown, set: (this: Record<string, unknown>, value: unknown) => void }

const options = ComputedFieldOptions as unknown as {
  computed: Record<string, ComputedDefinition>
  methods: Record<string, (...args: unknown[]) => unknown>
  data: () => Record<string, unknown>
}

function makeContext(overrides: Record<string, unknown> = {}) {
  const field = {
    id: COMPUTED_ID,
    type: 'computed',
    mode: 'number',
    formula: '',
    ...(overrides.field as Record<string, unknown> ?? {}),
  }

  const form = {
    properties: [
      { id: QTY_ID, name: 'כמות', type: 'number' },
      { id: PRICE_ID, name: 'מחיר', type: 'number' },
      { id: 'layout-block', name: 'כותרת', type: 'nf-text' },
      field,
    ],
    ...(overrides.form as Record<string, unknown> ?? {}),
  }

  const context: Record<string, unknown> = {
    ...options.data(),
    field,
    form,
    // The real $t interpolates; echoing the key plus its params is enough to
    // assert *which* warning fired and what it names.
    $t: (key: string, params?: Record<string, unknown>) => (
      params ? `${key}:${Object.values(params).join(',')}` : key
    ),
    $nextTick: () => Promise.resolve(),
    $refs: {},
    // Anything else the caller wants injected - a stub working-form store, for
    // the methods that write blocks back into the form.
    ...Object.fromEntries(Object.entries(overrides).filter(([key]) => key !== 'field' && key !== 'form')),
  }

  // Options-API computeds are plain functions (or get/set pairs); wire them up
  // so they can read each other through `this`, exactly as Vue does.
  for (const [name, definition] of Object.entries(options.computed)) {
    const getter = typeof definition === 'function' ? definition : definition.get
    const setter = typeof definition === 'function' ? undefined : definition.set

    Object.defineProperty(context, name, {
      get: () => getter.call(context),
      set: setter ? (value: unknown) => setter.call(context, value) : undefined,
      configurable: true,
    })
  }

  // Methods live on `this` in a real component, so one may call another. Bind
  // them here or a method that delegates to a helper explodes under the shim
  // while working perfectly in the editor.
  for (const [name, method] of Object.entries(options.methods)) {
    context[name] = (...args: unknown[]) => method.apply(context, args)
  }

  return context
}

const call = (context: Record<string, unknown>, method: string, ...args: unknown[]) =>
  options.methods[method].apply(context, args)

describe('ComputedFieldOptions number-mode authoring', () => {
  describe('reference picker', () => {
    it('offers every answerable field except the computed field itself', () => {
      const names = (makeContext().referenceOptions as { id: string, name: string }[])
      expect(names.map((option) => option.id)).toEqual([QTY_ID, PRICE_ID])
    })

    it('excludes layout blocks, which hold no answer', () => {
      const ids = (makeContext().referenceOptions as { id: string }[]).map((o) => o.id)
      expect(ids).not.toContain('layout-block')
    })

    it('appends the reference when the author has not placed a caret', () => {
      const context = makeContext({ field: { formula: '10 * ' } })
      call(context, 'insertReference', QTY_ID)
      expect((context.field as { formula: string }).formula).toBe(`10 * {${QTY_ID}}`)
    })

    it('inserts at the caret the textarea had when it lost focus', () => {
      const context = makeContext({ field: { formula: '1 +  + 2' } })
      call(context, 'rememberCaret', { target: { selectionStart: 4 } })
      call(context, 'insertReference', QTY_ID)
      expect((context.field as { formula: string }).formula).toBe(`1 + {${QTY_ID}} + 2`)
    })

    it('refuses an insert that would exceed the length the server accepts', () => {
      const formula = '1'.repeat(1024)
      const context = makeContext({ field: { formula } })
      call(context, 'insertReference', QTY_ID)
      expect((context.field as { formula: string }).formula).toBe(formula)
    })

    it('reports having nothing to offer on a form with no other fields', () => {
      const context = makeContext({ form: { properties: [] } })
      expect(context.referenceOptions).toEqual([])
    })
  })

  describe('warnings', () => {
    const warn = (formula: string) => makeContext({ field: { formula } }).formulaWarnings as string[]

    it('says an empty formula produces an empty field', () => {
      expect(warn('')).toEqual(['editor.field_options.computed.warning_no_formula'])
      expect(warn('   ')).toEqual(['editor.field_options.computed.warning_no_formula'])
    })

    it('names the references that match no field', () => {
      expect(warn(`{${QTY_ID}} + {ghost}`)).toContain(
        'editor.field_options.computed.warning_unknown_reference:{ghost}',
      )
    })

    it('catches a self reference, which can never resolve', () => {
      expect(warn(`{${COMPUTED_ID}} + 1`)).toContain(
        'editor.field_options.computed.warning_self_reference',
      )
    })

    it('catches a formula that cannot evaluate whatever the answers are', () => {
      expect(warn(`{${QTY_ID}} +`)).toContain(
        'editor.field_options.computed.warning_not_evaluable',
      )
    })

    it('stays silent on a formula that is simply correct', () => {
      expect(warn(`({${QTY_ID}} * {${PRICE_ID}}) * 1.17`)).toEqual([])
    })

    it('does not flag supported function names or argument commas as invalid characters', () => {
      const context = makeContext({
        field: { formula: `ROUND(MAX({${QTY_ID}}, {${PRICE_ID}}), 2)` },
      })

      expect(context.parseErrorCode).toBeNull()
      expect(context.formulaWarnings).toEqual([])
    })

    it('does not repeat the inline parse error as a warning', () => {
      // `#` is rejected by the charset check, which already renders under the
      // textarea; saying "cannot be evaluated" as well is just noise.
      const warnings = warn(`{${QTY_ID}} # 2`)
      expect(warnings).not.toContain('editor.field_options.computed.warning_not_evaluable')
    })
  })
})

describe('ComputedFieldOptions endpoint warnings', () => {
  type EndpointWarning = { text: string; blocking?: boolean }

  it('warns when a chosen endpoint is no longer a selectable date field', () => {
    const context = makeContext({
      field: {
        mode: 'time_difference',
        from_field: 'deleted-field',
        to_field: 'also-gone',
      },
      form: { properties: [] },
    })

    expect((context.endpointWarnings as EndpointWarning[]).map((warning) => warning.text)).toContain(
      'editor.field_options.computed.warning_endpoint_unavailable',
    )
  })

  // A mixed pair produces no value at all, so it reads as an error rather than
  // as one of the amber hints beside it.
  it('marks a scale mismatch as blocking, since the field cannot resolve', () => {
    const from = { id: 'from-id', name: 'כניסה', type: 'date', time_only: true }
    const to = { id: 'to-id', name: 'יציאה', type: 'date', with_time: true }
    const context = makeContext({
      field: { mode: 'time_difference', from_field: from.id, to_field: to.id },
      form: { properties: [from, to] },
    })

    expect(context.endpointWarnings).toEqual([
      { text: 'editor.field_options.computed.warning_scale_mismatch', blocking: true },
    ])
  })

  it('stays silent when both endpoints resolve', () => {
    const from = { id: 'from-id', name: 'כניסה', type: 'date', with_time: true }
    const to = { id: 'to-id', name: 'יציאה', type: 'date', with_time: true }
    const context = makeContext({
      field: { mode: 'time_difference', from_field: from.id, to_field: to.id },
      form: { properties: [from, to] },
    })

    expect(context.endpointWarnings).toEqual([])
  })

  it('stays silent for a pair of hours-only fields', () => {
    const from = { id: 'from-id', name: 'כניסה', type: 'date', time_only: true }
    const to = { id: 'to-id', name: 'יציאה', type: 'date', time_only: true }
    const context = makeContext({
      field: { mode: 'time_difference', from_field: from.id, to_field: to.id },
      form: { properties: [from, to] },
    })

    expect(context.endpointWarnings).toEqual([])
  })
})

/**
 * Quiz scoring: an author with a twelve-question questionnaire should never
 * have to hand-type twelve UUID references, nor work out by hand where the
 * thirds of her own score range fall.
 */
describe('ComputedFieldOptions score authoring', () => {
  const scoredQuestion = (id: string, scores: number[], type = 'select') => ({
    id,
    name: id,
    type,
    option_scores_enabled: true,
    [type]: {
      options: scores.map((score, index) => ({ id: `${id}-${index}`, name: `${id}-${index}`, score })),
    },
  })

  const makeScoreContext = (
    questions: Record<string, unknown>[],
    fieldOverrides: Record<string, unknown> = {},
    existingProperties: Record<string, unknown>[] = [],
  ) => {
    const field = { id: COMPUTED_ID, type: 'computed', mode: 'number', formula: '', name: 'ניקוד', ...fieldOverrides }
    const properties = [...questions, field]
    const store = {
      content: { properties: [...properties, ...existingProperties] },
      setProperties(next: Record<string, unknown>[]) {
        this.content.properties = next
      },
    }

    const context = makeContext({ field, form: { properties }, workingFormStore: store })

    // `makeContext` copies the field, and the copy is the one the methods
    // write to - the same shape the editor sees.
    return { context, store, field: context.field as Record<string, unknown> }
  }

  describe('sum shortcut', () => {
    it('offers itself only when a question actually has a points table', () => {
      const { context } = makeScoreContext([{ id: 'q1', name: 'q1', type: 'select', select: { options: [] } }])
      expect(context.scoredFieldIds).toEqual([])
    })

    it('sums every scored question in one click', () => {
      const { context, field } = makeScoreContext([scoredQuestion('q1', [1, 2]), scoredQuestion('q2', [1, 2])])

      call(context, 'insertScoreSum')

      expect(field.formula).toBe('{q1} + {q2}')
    })

    it('appends to a formula the author already started instead of overwriting it', () => {
      const { context, field } = makeScoreContext(
        [scoredQuestion('q1', [1, 2])],
        { formula: '10' },
      )

      call(context, 'insertScoreSum')

      expect(field.formula).toBe('10 + {q1}')
    })

    it('adds only the question that is missing, so a second click cannot double-count', () => {
      const { context, field } = makeScoreContext(
        [scoredQuestion('q1', [1, 2]), scoredQuestion('q2', [1, 2])],
        { formula: '{q1}' },
      )

      call(context, 'insertScoreSum')
      expect(field.formula).toBe('{q1} + {q2}')

      call(context, 'insertScoreSum')
      expect(field.formula).toBe('{q1} + {q2}')
    })

    it('tells the author the total she can reach', () => {
      const { context } = makeScoreContext(
        [scoredQuestion('q1', [1, 4]), scoredQuestion('q2', [1, 4])],
        { formula: '{q1} + {q2}' },
      )

      expect(context.scoreRangeHint).toBe('editor.field_options.computed.score_range_hint:2,8')
    })

    it('claims no total for questions the formula does not add up', () => {
      // The range describes what this field can produce, not what the form
      // could score if it summed everything. Quoting the second number before
      // the formula reads the question is a promise about someone else's total.
      const { context } = makeScoreContext(
        [scoredQuestion('q1', [1, 4]), scoredQuestion('q2', [1, 4])],
        { formula: '{q1}' },
      )

      expect(context.scoreRangeHint).toBe('editor.field_options.computed.score_range_hint:1,4')
    })

    it('says nothing before the formula reads any scored question', () => {
      // The empty formula is where every score field starts. Quoting the whole
      // form's total there would describe a field that computes nothing yet.
      const { context } = makeScoreContext([scoredQuestion('q1', [1, 4]), scoredQuestion('q2', [1, 4])])

      expect(context.scoreRangeHint).toBeNull()
    })
  })

  describe('result bands', () => {
    it('offers the ladder once the formula reads a scored question', () => {
      const { context } = makeScoreContext(
        [scoredQuestion('q1', [1, 4]), scoredQuestion('q2', [1, 4])],
        { formula: '{q1} + {q2}' },
      )

      expect(context.canAddScoreBands).toBe(true)
    })

    it('offers nothing until the formula actually reads a scored question', () => {
      const { context } = makeScoreContext([scoredQuestion('q1', [1, 4])], { formula: '1 + 1' })

      expect(context.canAddScoreBands).toBe(false)
    })

    it('offers nothing when every answer is worth the same, so there is nothing to band', () => {
      const { context } = makeScoreContext([scoredQuestion('q1', [3, 3])], { formula: '{q1}' })

      expect(context.canAddScoreBands).toBe(false)
    })

    it('offers nothing when the whole range is narrower than a point', () => {
      const { context } = makeScoreContext([scoredQuestion('q1', [0, 0.5])], { formula: '{q1}' })

      expect(context.canAddScoreBands).toBe(false)
    })

    it('reads a multi-select as any subset when working out the range', () => {
      // Every positive option can be chosen at once, so the ceiling is 3, not 2.
      const { context } = makeScoreContext(
        [scoredQuestion('q1', [1, 2], 'multi_select')],
        { formula: '{q1}' },
      )

      expect(context.scoreRangeHint).toBe('editor.field_options.computed.score_range_hint:0,3')
    })
  })
})

describe('ComputedFieldOptions sum shortcut availability', () => {
  const scoredQuestion = (id: string) => ({
    id,
    name: id,
    type: 'select',
    option_scores_enabled: true,
    select: { options: [{ id: `${id}-a`, name: `${id}-a`, score: 1 }] },
  })

  it('has nothing left to add once the formula reads every scored question', () => {
    const field = { id: COMPUTED_ID, type: 'computed', mode: 'number', formula: '{q1}' }
    const context = makeContext({ field, form: { properties: [scoredQuestion('q1'), field] } })

    // A button that is offered but does nothing on click reads as broken.
    expect(context.unsummedScoredFieldIds).toEqual([])
  })

  it('still offers the questions the formula has not picked up', () => {
    const field = { id: COMPUTED_ID, type: 'computed', mode: 'number', formula: '{q1}' }
    const context = makeContext({
      field,
      form: { properties: [scoredQuestion('q1'), scoredQuestion('q2'), field] },
    })

    expect(context.unsummedScoredFieldIds).toEqual(['q2'])
  })
})
