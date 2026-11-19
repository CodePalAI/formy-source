import { describe, expect, it } from 'vitest'
import { markStoredRepeaterEntries, resolveLiveRepeaterEntries } from '../../lib/forms/repeater-computed.js'
import { blankRepeaterEntry, compactRepeaterEntries, isRepeaterEntryEmpty, REPEATER_ENTRY_INDEX_KEY, repeaterTotalState } from '../../lib/forms/repeater.js'
import { hasComputedDependencyCycle, resolveLiveComputedValues } from '../../lib/forms/computed/timeDifference.js'
import { blankChildField, normalizeRepeaterProperty, repeaterReferenceProperties, totalCandidates } from '../../lib/forms/repeater-authoring.js'

const group = (fields: Record<string, any>[] = []) => ({
  id: 'lines',
  type: 'repeater',
  repeater: {
    fields: [
      { id: 'category', type: 'text', name: 'Category' },
      { id: 'amount', type: 'number', name: 'Amount' },
      { id: 'report', type: 'computed', name: 'Reporting amount', hidden: true, formula: '-{amount}' },
      ...fields,
    ],
  },
})

describe('per-entry calculations', () => {
  it('negates each row independently without modifying respondent answers', () => {
    const answers = [{ category: 'A', amount: 100 }, { category: 'B', amount: '25.5' }, { category: null, amount: null }]
    const calculated = resolveLiveRepeaterEntries(group(), answers)
    expect(calculated.map(entry => entry.report)).toEqual([-100, -25.5, null])
    expect(answers[0]).not.toHaveProperty('report')
    expect(repeaterTotalState(calculated, 'report', -125.5)?.balanced).toBe(true)
  })

  it('resolves out-of-order siblings and top-level computed sources', () => {
    const property = group([
      { id: 'converted', type: 'computed', formula: '{later} * {factor}' },
      { id: 'later', type: 'computed', formula: '-{report}' },
    ])
    const form = [
      { id: 'rate', type: 'number' },
      { id: 'factor', type: 'computed', formula: '{rate} + 1' },
      property,
    ]
    const calculated = resolveLiveRepeaterEntries(property, [{ amount: 10 }, { amount: 20 }], form, { rate: 2, factor: 999 })
    expect(calculated.map(entry => entry.converted)).toEqual([30, 60])
  })

  it('does not trust saved computed cells or revive them after clearing the source', () => {
    expect(resolveLiveRepeaterEntries(group(), [{ category: 'A', amount: null, report: -999 }])[0].report).toBeNull()
    expect(resolveLiveRepeaterEntries(group(), [{ category: 'A', amount: 0, report: -999 }])[0].report).toBe(0)
  })

  it('fails closed on cycles, including prefilled forged values and dependents', () => {
    const property = group([
      { id: 'a', type: 'computed', formula: '{b} + 1' },
      { id: 'b', type: 'computed', formula: '{a} + 1' },
      { id: 'dependent', type: 'computed', formula: '{a} * 2' },
    ])
    const [calculated] = resolveLiveRepeaterEntries(property, [{ amount: 10, a: 1, b: 2, dependent: 3 }])
    expect(calculated).toMatchObject({ report: -10, a: null, b: null, dependent: null })
    expect(hasComputedDependencyCycle('a', property.repeater.fields)).toBe(true)
  })

  it('cannot read another group or a deleted field from a stale payload', () => {
    const property = group([{ id: 'old', type: 'computed', formula: '{deleted} * 2' }])
    const [calculated] = resolveLiveRepeaterEntries(property, [{ amount: 10, deleted: 99 }], [], { deleted: 99 })
    expect(calculated.old).toBeNull()
    expect(resolveLiveComputedValues({ properties: [{ id: 'x', type: 'computed', formula: '{deleted}' }] }, { deleted: 99 })).toEqual({})
  })

  it('gives siblings priority over an identically named legacy top-level id', () => {
    expect(resolveLiveRepeaterEntries(group(), [{ amount: 10 }], [{ id: 'amount', type: 'number' }], { amount: 999 })[0].report).toBe(-10)
  })

  it('reads hidden sibling prefills from the definition, not the payload', () => {
    const property = group([
      { id: 'rate', type: 'number', hidden: true, prefill: 2 },
      { id: 'converted', type: 'computed', formula: '{amount} * {rate}' },
    ])
    expect(resolveLiveRepeaterEntries(property, [{ amount: 10, rate: 999 }])[0].converted).toBe(20)
  })

  it('uses a hidden top-level default without requiring a posted value', () => {
    const property = group([{ id: 'converted', type: 'computed', formula: '{amount} * {factor}' }])
    expect(resolveLiveRepeaterEntries(property, [{ amount: 10 }], [
      { id: 'factor', type: 'number', hidden: true, prefill: 2 }, property,
    ])[0].converted).toBe(20)
  })

  it('never trusts stale top-level values after the global calculation cap is exceeded', () => {
    const property = group([{ id: 'converted', type: 'computed', formula: '{amount} * {factor}' }])
    const topFields = Array.from({ length: 50 }, (_, i) => ({ id: i ? `field${i}` : 'factor', type: 'computed', formula: '2' }))
    expect(resolveLiveRepeaterEntries(property, [{ amount: 10, converted: 999 }], [...topFields, property], { factor: 999 })[0].converted).toBeNull()
  })

  it('bounds total work across groups, not only within the current group', () => {
    const property = group()
    const other = { id: 'other', type: 'repeater', repeater: { fields: Array.from({ length: 10 }, (_, i) => ({ id: `f${i}`, type: 'text' })) } }
    expect(resolveLiveRepeaterEntries(property, [{ amount: 10 }], [property, other], { other: Array.from({ length: 100 }, () => ({ f0: 1 })) })[0].report).toBeNull()
  })

  it('does not let blank rows in another group exhaust the calculation budget', () => {
    const property = group()
    const other = { id: 'other', type: 'repeater', repeater: { fields: Array.from({ length: 10 }, (_, i) => ({ id: `f${i}`, type: 'text' })) } }
    const [entry] = resolveLiveRepeaterEntries(property, [{ amount: 10 }], [property, other], {
      other: Array.from({ length: 100 }, () => ({ f0: null })),
    })
    expect(entry.report).toBe(-10)
  })

  it('counts only answered rows in the current group without removing blank controls', () => {
    const property = group(Array.from({ length: 7 }, (_, i) => ({ id: `f${i}`, type: 'text' })))
    const other = { ...group(), id: 'other' }
    const entries = [{ amount: 10 }, ...Array.from({ length: 99 }, () => ({ amount: null }))]
    const calculated = resolveLiveRepeaterEntries(property, entries, [property, other], { other: [{ amount: 20 }] })
    expect(calculated).toHaveLength(100)
    expect(calculated[0].report).toBe(-10)
    expect(calculated.slice(1).every(entry => entry.report === null)).toBe(true)
  })

  it('still counts retained answers in legacy groups without current children', () => {
    const property = group(Array.from({ length: 7 }, (_, i) => ({ id: `f${i}`, type: 'text' })))
    const legacy = { id: 'legacy', type: 'repeater', repeater: {
      fields: [], removed_fields: [{ id: 'retired', type: 'text' }],
    } }
    const calculated = resolveLiveRepeaterEntries(property, Array.from({ length: 100 }, () => ({ amount: 1 })),
      [property, legacy], { legacy: [{ retired: 'Preserved answer' }] })
    expect(calculated.every(entry => entry.report === null)).toBe(true)
  })

  it.each(['42', '{factor}'])('does not evaluate %s for an identity-only row', (formula) => {
    const property = group([{ id: 'derived', type: 'computed', formula }])
    const [entry] = resolveLiveRepeaterEntries(property, [{ [REPEATER_ENTRY_INDEX_KEY]: 0 }], [
      { id: 'factor', type: 'number' }, property,
    ], { factor: 7 })
    expect(entry.derived).toBeNull()
    expect(compactRepeaterEntries([entry], property)).toEqual([])
  })
})

describe('authoring and empty-row semantics', () => {
  it('keeps hidden or computed values from creating an otherwise blank row', () => {
    const property = group([{ id: 'constant', type: 'computed', formula: '42' }])
    const entries = [{ category: null, amount: null, constant: 42 }, { category: 'A', amount: 0, report: 0 }]
    expect(isRepeaterEntryEmpty(entries[0], property)).toBe(true)
    expect(compactRepeaterEntries(entries, property)).toEqual([entries[1]])
    expect(blankRepeaterEntry(property)).toEqual({ category: null, amount: null })
  })

  it.each([0, 3])('ignores saved row identity %s even without a group definition', (index) => {
    const row = { [REPEATER_ENTRY_INDEX_KEY]: index }
    expect(isRepeaterEntryEmpty(row)).toBe(true)
    expect(compactRepeaterEntries([row])).toEqual([])
  })

  it.each([
    { type: 'computed' },
    { type: 'computed', hidden: true },
    { type: 'text', hidden: true },
  ])('ignores retired $type cells with hidden=$hidden when an item is cleared', (definition) => {
    const base = group([{ id: 'internal', type: 'text', hidden: true }])
    const property = {
      ...base,
      repeater: { ...base.repeater, removed_fields: [{ id: 'retired', ...definition }] },
    }
    const cleared = { amount: null, report: 42, internal: 'prefill', retired: -100 }
    const filled = { ...cleared, amount: 50, [REPEATER_ENTRY_INDEX_KEY]: 0 }
    expect(isRepeaterEntryEmpty(cleared, property)).toBe(true)
    expect(isRepeaterEntryEmpty(filled, property)).toBe(false)
    expect(compactRepeaterEntries([cleared, filled], property)).toEqual([filled])
    expect(filled.retired).toBe(-100)
  })

  it.each([
    { value: 0, hidden: undefined },
    { value: 'Original answer', hidden: undefined },
    { value: 0, hidden: false },
    { value: 0, hidden: 0 },
    { value: 0, hidden: '0' },
  ])('keeps archived input $value with hidden=$hidden as a filled item', ({ value, hidden }) => {
    const base = group()
    const property = {
      ...base,
      repeater: { ...base.repeater, removed_fields: [{ id: 'retired', type: 'text', hidden }] },
    }
    const row = { amount: null, report: -100, retired: value, [REPEATER_ENTRY_INDEX_KEY]: 0 }
    expect(isRepeaterEntryEmpty(row, property)).toBe(false)
    expect(compactRepeaterEntries([row], property)).toEqual([row])
  })

  it.each([
    { activeType: 'number', archivedType: 'computed', empty: false },
    { activeType: 'computed', archivedType: 'number', empty: true },
  ])('prefers a restored $activeType field over its archived $archivedType definition', ({ activeType, archivedType, empty }) => {
    const property = {
      id: 'lines', type: 'repeater',
      repeater: {
        fields: [{ id: 'restored', type: activeType }],
        removed_fields: [{ id: 'restored', type: archivedType }],
      },
    }
    expect(isRepeaterEntryEmpty({ restored: 0 }, property)).toBe(empty)
  })

  it('authors a real formula field and preserves it through normalization', () => {
    const child = { ...blankChildField('computed', 'Report'), formula: '-{amount}', hidden: true, required: true, prefill: 999 }
    const property = group([child])
    const saved = normalizeRepeaterProperty(property).repeater.fields.at(-1)
    expect(saved).toMatchObject({ type: 'computed', formula: '-{amount}', hidden: true, required: false })
    expect(saved).not.toHaveProperty('prefill')
    expect(totalCandidates(property).map(field => field.id)).toContain(child.id)
  })

  it('offers sibling fields and scalar top-level fields, not whole groups', () => {
    const property = group()
    expect(repeaterReferenceProperties([property, { id: 'invoice_date', type: 'date' }, { id: 'note', type: 'nf-text' }], property).map(field => field.id))
      .toEqual(['category', 'amount', 'report', 'invoice_date'])
  })

  it('does not invent an editor cycle through a parent calculation with a shadowed input id', () => {
    const property = group()
    property.repeater.fields[2].formula = '{factor}'
    const properties = [
      { id: 'report', type: 'number' },
      { id: 'factor', type: 'computed', formula: '{report} + 1' },
      property,
    ]
    const scope = repeaterReferenceProperties(properties, property)
    expect(hasComputedDependencyCycle('report', scope)).toBe(false)
    expect(resolveLiveComputedValues({ properties: scope }, { amount: 2, factor: 11 }).report).toBe(11)
    expect(resolveLiveRepeaterEntries(property, [{ amount: 2 }], properties, { report: 10 })[0].report).toBe(11)
    expect(properties[1].type).toBe('computed')
  })

  it('keeps the original identity of saved rows through removals and excludes blank new rows', () => {
    const property = group()
    const original = [{ amount: 10, report: -10 }, { amount: 20, report: -20 }]
    const marked = markStoredRepeaterEntries(property, original)
    expect(marked.map(entry => entry[REPEATER_ENTRY_INDEX_KEY])).toEqual([0, 1])
    expect(markStoredRepeaterEntries(property, [marked[1], { amount: 30 }])).toEqual([
      { amount: 20, report: -20, [REPEATER_ENTRY_INDEX_KEY]: 1 }, { amount: 30 },
    ])
    expect(original[0]).not.toHaveProperty(REPEATER_ENTRY_INDEX_KEY)
  })
})
