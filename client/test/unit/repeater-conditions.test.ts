import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import fixture from '../fixtures/repeater-scoped-parity.json'
import scalarFixture from '../fixtures/repeater-scalar-parity.json'
import { resolveLiveRepeaterEntries, resolveLiveRepeaterEntryStates, resolveRepeaterEntryState, resolveRepeaterEntryStates } from '../../lib/forms/repeater-computed.js'
import { fromRepeaterConditionEditorTree, repeaterConditionCandidates, repeaterConditionEditorFields, repeaterConditionOperators, toRepeaterConditionEditorTree, validateRepeaterDependencies } from '../../lib/forms/repeater-conditions.js'
import { normalizeRepeaterProperty } from '../../lib/forms/repeater-authoring.js'
import { blankRepeaterEntry, compactRepeaterEntries, repeaterDefinitionAvailability, repeaterEntriesSum, REPEATER_ALLOWED_CHILD_KEYS } from '../../lib/forms/repeater.js'
import { isRepeaterValueUsable } from '../../lib/forms/repeater-cell.js'
import { resolveLiveComputedValues } from '../../lib/forms/computed/timeDifference.js'

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value))
const group = () => copy(fixture.properties[4]) as Record<string, any>
const condition = (id: string, type = 'select', value: any = 'Equipment', scope = 'item') => ({
  version: 1,
  conditions: {
    identifier: id,
    value: { property_meta: { id, type, scope, ...(scope === 'item' ? { repeater_id: 'lines' } : {}) }, operator: 'equals', value },
  },
})

describe('explicitly scoped repeater conditions', () => {
  it.each(['generates_uuid', 'generates_auto_increment_id'])(
    'excludes %s and its calculated dependents from both visibility operands, not ordinary calculations',
    (flag) => {
      const generated = { id: 'generated', name: 'Generated', type: 'text', hidden: true, [flag]: true }
      const derived = { id: 'derived', name: 'Derived', type: 'computed', formula: '{generated} + 1' }
      const detail = { id: 'detail', name: 'Detail', type: 'text', required: true, show_when: condition('generated', 'text', null, 'form') }
      const property = { id: 'lines', type: 'repeater', repeater: { fields: [
        { id: 'name', name: 'Name', type: 'text' },
        { id: 'report', name: 'Report', type: 'computed', formula: '{derived} * 2' },
        detail,
      ] } }
      const properties = [generated, derived, property]
      const before = copy(properties)
      expect(repeaterConditionCandidates(properties, property, 'detail').map(candidate => candidate.reference.id)).toEqual(['name'])
      expect(properties).toEqual(before)

      for (const operator of ['is_empty', 'is_not_empty']) {
        detail.show_when.conditions.value.operator = operator
        expect(validateRepeaterDependencies(properties)).toContainEqual(expect.objectContaining({
          childId: 'detail', path: 'repeater.fields.2.show_when', error: 'INVALID_FIELD_REFERENCE',
        }))
      }
      for (const [id, scope] of [['derived', 'form'], ['report', 'item']]) {
        detail.show_when = condition(id, 'computed', 1, scope)
        expect(validateRepeaterDependencies(properties)).toContainEqual(expect.objectContaining({
          childId: 'detail', error: 'INVALID_FIELD_REFERENCE',
        }))
      }
      detail.show_when = condition('name', 'text', { field_ref: { id: 'generated', type: 'text', scope: 'form' } })
      expect(validateRepeaterDependencies(properties)).toContainEqual(expect.objectContaining({
        childId: 'detail', error: 'INVALID_COMPARISON_REFERENCE',
      }))

      property.repeater.fields = property.repeater.fields.filter(field => field.id !== 'detail')
      expect(validateRepeaterDependencies(properties)).toEqual([])
      generated[flag] = false
      expect(repeaterConditionCandidates(properties, property).map(candidate => candidate.reference.id))
        .toEqual(['name', 'report', 'generated', 'derived'])
    },
  )

  it('keeps sibling-first calculated visibility when a sibling shadows a generated root ID', () => {
    const property = { id: 'lines', type: 'repeater', repeater: { fields: [
      { id: 'generated', type: 'number' },
      { id: 'report', type: 'computed', formula: '{generated} + 1' },
      { id: 'detail', type: 'text', show_when: condition('report', 'computed', 2) },
    ] } }
    const properties = [{ id: 'generated', type: 'text', generates_uuid: true }, property]
    expect(validateRepeaterDependencies(properties)).toEqual([])
    expect(repeaterConditionCandidates(properties, property, 'detail').map(candidate => candidate.key))
      .toEqual(['item:lines:generated', 'item:lines:report'])
  })

  it('keeps its inline Hebrew defaults identical to the locale bundle', () => {
    const he = JSON.parse(readFileSync(new URL('../../i18n/lang/he.json', import.meta.url), 'utf8'))
    const bundle = he.editor.field_options.repeater.dependency_errors
    const property = { id: 'lines', type: 'repeater', repeater: { fields: [
      { id: 'detail', name: 'detail', type: 'text', show_when: condition('missing', 'text', 'x') },
    ] } }

    const [error] = validateRepeaterDependencies([property])
    expect(error.message).toBe(bundle.invalid_field_reference.replace('{name}', 'detail'))
  })

  it('localizes dependency errors through i18n keys', () => {
    const en = JSON.parse(readFileSync(new URL('../../i18n/lang/en.json', import.meta.url), 'utf8'))
    const translate = (key: string, params?: Record<string, string>) => {
      const text = key.split('.').reduce((value, part) => value?.[part], en)
      return String(text).replace(/\{(\w+)\}/g, (_, name) => params?.[name] ?? '')
    }
    const property = { id: 'lines', type: 'repeater', repeater: { fields: [
      { id: 'detail', name: 'detail', type: 'text', show_when: condition('missing', 'text', 'x') },
    ] } }

    expect(validateRepeaterDependencies([property], translate)).toContainEqual(expect.objectContaining({
      childId: 'detail',
      error: 'INVALID_FIELD_REFERENCE',
      message: 'In “detail”: choose an existing single-value field from this item or the form. A whole item list or a field from another list cannot be compared.',
    }))
  })

  it('exports the same closed child-key allowlist used by canonical PHP validation', () => {
    const schema = readFileSync(new URL('../../../api/app/Service/Forms/RepeaterSchema.php', import.meta.url), 'utf8')
    const definition = schema.match(/public const ALLOWED_CHILD_KEYS = \[([\s\S]*?)\];/)?.[1]
    expect(definition).toBeDefined()
    const keys = Array.from(definition!.matchAll(/'([^']+)'/g), match => match[1])
    expect(REPEATER_ALLOWED_CHILD_KEYS).toEqual(keys)
    expect(Object.isFrozen(REPEATER_ALLOWED_CHILD_KEYS)).toBe(true)
    for (const unsupported of ['validation', 'disabled', 'hide_field_name', 'align', 'ai_locked']) {
      expect(REPEATER_ALLOWED_CHILD_KEYS).not.toContain(unsupported)
    }
  })

  it.each(scalarFixture)('shares the server scalar contract: $name', ({ field, value, usable }) => {
    expect(isRepeaterValueUsable(field, value)).toBe(usable)
  })

  it('matches the shared server contract independently for each item', () => {
    const raw = copy(fixture.answers)
    const property = group()
    expect(validateRepeaterDependencies(fixture.properties)).toEqual([])
    raw.lines.forEach((entry, index) => {
      expect(resolveRepeaterEntryState(property, entry, fixture.properties, raw)).toEqual(fixture.states[index])
    })
    const effective = resolveLiveRepeaterEntries(property, raw.lines, fixture.properties, raw)
    expect(repeaterEntriesSum(effective, 'amount')).toBe(300)
    expect(repeaterEntriesSum(effective, 'applicable_report')).toBe(-10)
    expect(raw).toEqual(fixture.answers)
  })

  it('batches full item states and derives effective entries through the same public API', () => {
    const raw = copy(fixture.answers)
    const property = group()
    const states = resolveLiveRepeaterEntryStates(property, raw.lines, fixture.properties, raw)
    expect(states).toEqual(fixture.states)
    expect(resolveLiveRepeaterEntries(property, raw.lines, fixture.properties, raw)).toEqual(states.map(state => state.values))
    expect(resolveRepeaterEntryStates).toBe(resolveLiveRepeaterEntryStates)
    expect(resolveLiveRepeaterEntryStates(property, null, fixture.properties, raw)).toEqual([])
    expect(raw).toEqual(fixture.answers)
  })

  it.each([false, true])('preserves a fourth empty item against stale three-item context, with scoped logic=%s', (scoped) => {
    const freeze = <T>(value: T): T => {
      if (value && typeof value === 'object') {
        Object.values(value).forEach(freeze)
        Object.freeze(value)
      }
      return value
    }
    const property = freeze({
      id: 'lines', type: 'repeater', min_entries: 3, max_entries: 20,
      repeater: { fields: [
        { id: 'category', type: 'select', select: { options: Array.from({ length: 32 }, (_, i) => ({ id: `category-${i}`, name: `Category ${i}` })) } },
        {
          id: 'subcategory', type: 'select',
          select: { options: Array.from({ length: 6 }, (_, i) => ({ id: `subcategory-${i}`, name: `Subcategory ${i}` })) },
          ...(scoped ? { show_when: condition('category', 'select', 'Category 0') } : {}),
        },
        { id: 'amount', type: 'number' },
        { id: 'report', type: 'computed', hidden: true, formula: '-{amount}' },
      ] },
    })
    const properties = freeze([
      { id: 'invoice_date', type: 'date' },
      { id: 'month', type: 'computed', hidden: true, formula: 'MONTH({invoice_date})' },
      property,
    ])
    const initialRows = freeze(Array.from({ length: 3 }, () => blankRepeaterEntry(property)))
    const coldRoot = freeze({ invoice_date: '2026-12-31', lines: initialRows })
    expect(resolveLiveRepeaterEntryStates(property, initialRows, properties, coldRoot)).toHaveLength(3)
    const added = freeze(blankRepeaterEntry(property))
    const liveRows = freeze([...initialRows, added])
    const currentRoot = freeze({ ...coldRoot, lines: liveRows })
    for (const root of [coldRoot, currentRoot, coldRoot]) {
      const states = resolveLiveRepeaterEntryStates(property, liveRows, properties, root)
      expect(states).toHaveLength(4)
      expect(resolveLiveRepeaterEntries(property, liveRows, properties, root)).toHaveLength(4)
      expect(states[3]).toEqual(resolveRepeaterEntryState(property, added, properties, root))
      expect(states[3].values.report).toBeNull()
      expect(resolveLiveComputedValues({ properties }, root)).toEqual({ month: 12 })
      expect(liveRows).toHaveLength(4)
      expect(liveRows[3]).toBe(added)
      expect(added).not.toHaveProperty('report')
    }
    expect(coldRoot.lines).toHaveLength(3)
    expect(currentRoot.lines).toBe(liveRows)
  })

  it('offers authoring recovery without making conditional-only required lists optional', () => {
    const property = { id: 'lines', type: 'repeater', required: true, min_entries: 2, repeater: { fields: [
      { id: 'detail', type: 'text', show_when: condition('category', 'select', 'Root A', 'form') },
      { id: 'report', type: 'computed', hidden: true, formula: '1' },
    ] } }
    const availability = repeaterDefinitionAvailability(property)
    expect(availability).toMatchObject({ requiresInput: true, hasInput: true, hasUnconditionalInput: false })
    expect(availability.warning).toContain('ודאו שיש שאלה זמינה', 'חובת המילוי')
    const inactive = resolveLiveRepeaterEntryStates(property, [{ detail: 'stale', report: 999 }], fixture.properties.slice(0, 4), { category: 'Root B' })
    expect(inactive[0].visibleIds).toEqual([])
    expect(compactRepeaterEntries(inactive.map(state => state.values), property)).toEqual([])
    expect(property.required).toBe(true)
    expect(property.min_entries).toBe(2)
    expect(repeaterDefinitionAvailability({ ...property, required: false }).warning).toBeNull()
    expect(repeaterDefinitionAvailability({ ...property, hidden: true }).warning).toBeNull()
    expect(repeaterDefinitionAvailability({ ...property, repeater: { fields: [{ id: 'report', type: 'computed', hidden: true }] } }).warning).toContain('הוסיפו שאלה')
  })

  it('restores only transient raw answers when a source changes back', () => {
    const property = group()
    const entry = { category: 'Equipment', subcategory: 'Laptops', detail: 'Saved locally', amount: 100 }
    expect(resolveRepeaterEntryState(property, entry).values.detail).toBe('Saved locally')
    entry.category = 'Travel'
    expect(resolveRepeaterEntryState(property, entry).values).not.toHaveProperty('detail')
    expect(entry.detail).toBe('Saved locally')
    entry.category = 'Equipment'
    expect(resolveRepeaterEntryState(property, entry).values.detail).toBe('Saved locally')
  })

  it('cannot read matching ids from a different group or confuse a root collision', () => {
    const property = group()
    const other = { ...group(), id: 'other' }
    const data = { ...fixture.answers, category: 'Root B', other: [{ category: 'Equipment' }] }
    const state = resolveRepeaterEntryState(property, fixture.answers.lines[0], [...fixture.properties, other], data)
    expect(state.visibleIds).toContain('subcategory')
    expect(state.values).not.toHaveProperty('applicable_amount')
    property.repeater.fields[0].show_when.conditions.value.property_meta.repeater_id = 'other'
    expect(validateRepeaterDependencies([property]).some(error => error.error === 'INVALID_FIELD_REFERENCE')).toBe(true)
    expect(resolveRepeaterEntryState(property, fixture.answers.lines[0], [property, other], data).values).not.toHaveProperty('subcategory')
  })

  it('compares explicitly scoped right operands without changing formula precedence', () => {
    const property = {
      id: 'lines', type: 'repeater', repeater: { fields: [
        { id: 'match', type: 'text', show_when: condition('amount', 'number', { field_ref: { id: 'amount', type: 'number', scope: 'form' } }) },
        { id: 'amount', type: 'number' },
        { id: 'report', type: 'computed', formula: '-{amount}' },
      ] },
    }
    const properties = [{ id: 'amount', type: 'number' }, property]
    expect(validateRepeaterDependencies(properties)).toEqual([])
    expect(resolveRepeaterEntryState(property, { amount: 10, match: 'yes' }, properties, { amount: 10 }).values).toMatchObject({ match: 'yes', report: -10 })
    expect(resolveRepeaterEntryState(property, { amount: 10, match: 'stale' }, properties, { amount: 20 }).values).toEqual({ amount: 10, report: -10 })
  })

  it('round-trips collision-safe flat picker ids and comparison mentions', () => {
    const property = group()
    const tree = condition('category', 'select', { field_ref: { id: 'category', type: 'select', scope: 'form' } }).conditions
    const candidates = repeaterConditionCandidates(fixture.properties, property, 'subcategory')
    expect(candidates.filter(candidate => candidate.field.id === 'category').map(candidate => candidate.key)).toEqual(['item:lines:category', 'form:category'])
    expect(new Set(repeaterConditionEditorFields(fixture.properties, property).map(field => field.id)).size).toBe(candidates.length + 1)
    const editorTree = toRepeaterConditionEditorTree(tree, fixture.properties, property)
    expect(editorTree.value.property_meta.id).toBe('item:lines:category')
    expect(editorTree.value.value).toContain('mention-field-id="form:category"')
    expect(fromRepeaterConditionEditorTree(editorTree, fixture.properties, property)).toEqual(tree)
  })

  it('does not silently turn mixed prose or multiple mentions into a single reference', () => {
    const property = group()
    const tree = condition('category', 'select', { field_ref: { id: 'category', type: 'select', scope: 'form' } }).conditions
    const editorTree = toRepeaterConditionEditorTree(tree, fixture.properties, property)
    const mention = editorTree.value.value
    for (const value of [`Prefix ${mention}`, `${mention} suffix`, `${mention}${mention}`]) {
      const result = fromRepeaterConditionEditorTree({ ...editorTree, value: { ...editorTree.value, value } }, fixture.properties, property)
      expect(result.value.value).toBe(value)
      property.repeater.fields[0].show_when.conditions = result
      expect(validateRepeaterDependencies([...fixture.properties.slice(0, 4), property]).length).toBeGreaterThan(0)
    }
  })

  it.each([
    ['missing', (field: any) => { field.show_when.conditions.value.property_meta.id = 'deleted' }],
    ['unscoped', (field: any) => { delete field.show_when.conditions.value.property_meta.scope }],
    ['wrong source type', (field: any) => { field.show_when.conditions.value.property_meta.type = 'number' }],
    ['whole list', (field: any) => { field.show_when = condition('lines', 'repeater', 'x', 'form') }],
    ['self reference', (field: any) => { field.show_when = condition('subcategory', 'text', 'x') }],
    ['wrong comparison type', (field: any) => { field.show_when.conditions.value.value = { field_ref: { id: 'amount', type: 'number', scope: 'item', repeater_id: 'lines' } } }],
    ['unscoped comparison mention', (field: any) => { field.show_when.conditions.value.value = '<span mention="true" mention-field-id="category">Category</span>' }],
    ['new version', (field: any) => { field.show_when.version = 2 }],
    ['hidden conflict', (field: any) => { field.hidden = true }],
    ['unknown operator', (field: any) => { field.show_when.conditions.value.operator = 'invented' }],
    ['whole-list literal', (field: any) => { field.show_when.conditions.value.value = ['Equipment'] }],
    ['empty comparison id', (field: any) => { field.show_when.conditions.value.value = { field_ref: { id: '', type: 'select', scope: 'form' } } }],
    ['malformed show-when', (field: any) => { field.show_when = false }],
    ['unsupported tree action', (field: any) => { field.show_when.conditions.actions = ['hide-block'] }],
    ['wrong result metadata', (field: any) => { field.show_when.conditions.value.property_meta.result_type = [] }],
  ])('rejects %s at the authoring boundary', (_name, change) => {
    const property = group()
    change(property.repeater.fields[0])
    const errors = validateRepeaterDependencies([...fixture.properties.slice(0, 4), property])
    expect(errors.length).toBeGreaterThan(0)
    for (const error of errors) {
      expect(error.message).toMatch(/בשדה "[^"]+": /)
      expect(error.message).toMatch(/בחרו|הזינו|הסירו|בטלו|טענו|צמצמו|בדקו|הוסיפו/)
      expect(error.message).not.toContain(error.error)
    }
  })

  it('detects cycles between conditions and later calculations while keeping unrelated output', () => {
    const property = group()
    property.repeater.fields[0].show_when = condition('report', 'computed', -100)
    property.repeater.fields[5].formula = '{subcategory}'
    expect(validateRepeaterDependencies([...fixture.properties.slice(0, 4), property]).length).toBeGreaterThan(0)
    const state = resolveRepeaterEntryState(property, fixture.answers.lines[0], fixture.properties, fixture.answers)
    expect(state.values).not.toHaveProperty('subcategory')
    expect(state.values.report).toBeNull()
    expect(state.values.row_month).toBe(12)
  })

  it('blocks a stale invalid choice and its calculation from activating downstream fields', () => {
    const property = group()
    property.repeater.fields[0] = { id: 'subcategory', type: 'select', select: { options: [{ id: 'ok', name: 'Current' }] } }
    property.repeater.fields[1].show_when = condition('subcategory', 'select', 'Removed')
    property.repeater.fields.push({ id: 'score', type: 'computed', formula: '{subcategory}' })
    property.repeater.fields.push({ id: 'derived_detail', type: 'text', show_when: condition('score', 'computed', 0) })
    const state = resolveRepeaterEntryState(property, { category: 'Equipment', amount: 1, subcategory: 'Removed', detail: 'stale', derived_detail: 'stale' }, fixture.properties)
    expect(state.values.subcategory).toBe('Removed')
    expect(state.values).not.toHaveProperty('detail')
    expect(state.values).not.toHaveProperty('derived_detail')
    expect(state.values.score).toBeNull()
  })

  it('does not count inactive-only or hidden-calculation-only items', () => {
    const property = group()
    property.repeater.fields.push({ id: 'constant', type: 'computed', hidden: true, formula: '42' })
    const values = resolveLiveRepeaterEntries(property, [{ subcategory: 'stale', detail: 'stale', report: 999 }], fixture.properties, fixture.answers)
    expect(values[0].constant).toBeNull()
    expect(compactRepeaterEntries(values, property)).toEqual([])
  })

  it.each([false, 0, '0'])('treats custom choice %s as a real scoped answer, including emptiness checks', (value) => {
    const showWhen = condition('choice', 'select', null)
    showWhen.conditions.value.operator = 'is_not_empty'
    const property = { id: 'lines', type: 'repeater', repeater: { fields: [
      { id: 'choice', type: 'select', allow_creation: true, select: { options: [] } },
      { id: 'detail', type: 'text', show_when: showWhen },
    ] } }
    expect(resolveRepeaterEntryState(property, { choice: value, detail: 'Kept' }).values).toEqual({ choice: value, detail: 'Kept' })
    expect(resolveRepeaterEntryState(property, { choice: null, detail: 'Removed' }).values).toEqual({ choice: null })
  })

  it('uses effective rows for the shared cell budget while retaining the bounded raw controls', () => {
    const property = group()
    const other = { id: 'other', type: 'repeater', repeater: { fields: Array.from({ length: 10 }, (_, i) => ({
      id: `f${i}`, type: 'text', show_when: condition('category', 'select', 'Root A', 'form'),
    })) } }
    const properties = [...fixture.properties.slice(0, 4), property, other]
    const root = { ...fixture.answers, category: 'Root B', other: Array.from({ length: 100 }, () => ({ f0: 'inactive' })) }
    const states = resolveRepeaterEntryStates(property, root.lines, properties, root)
    expect(states.map(state => state.values.report)).toEqual([-100, -100, -100])
    expect(root.other).toHaveLength(100)
    expect(root.other[0].f0).toBe('inactive')
  })

  it('does not use a withheld root option id or a hidden root answer to keep an item field active', () => {
    const property = { id: 'lines', type: 'repeater', repeater: { fields: [
      { id: 'detail', type: 'text', show_when: condition('choice', 'select', 'Allowed', 'form') },
      { id: 'value', type: 'number' },
    ] } }
    const rootCondition = condition('enabled', 'checkbox', null, 'form').conditions
    rootCondition.value.operator = 'is_checked'
    const choice = { id: 'choice', type: 'select', select: { options: [{ id: 'allowed-id', name: 'Allowed', conditions: rootCondition }] } }
    const properties = [{ id: 'enabled', type: 'checkbox' }, choice, property]
    const entry = { detail: 'stale', value: 1 }
    expect(resolveRepeaterEntryState(property, entry, properties, { enabled: true, choice: 'allowed-id' }).values.detail).toBe('stale')
    expect(resolveRepeaterEntryState(property, entry, properties, { enabled: false, choice: 'allowed-id' }).values).not.toHaveProperty('detail')
    choice.select.options[0].conditions = null
    Object.assign(choice, { hidden: true, logic: { conditions: rootCondition, actions: ['show-block'] } })
    expect(resolveRepeaterEntryState(property, entry, properties, { enabled: false, choice: 'allowed-id' }).values).not.toHaveProperty('detail')
  })

  it('bounds tree depth, count and literal size and only offers scoped-safe operators', () => {
    const property = group()
    const leaf = condition('category').conditions
    property.repeater.fields[0].show_when.conditions = { operatorIdentifier: 'and', children: Array.from({ length: 101 }, () => copy(leaf)) }
    expect(validateRepeaterDependencies([property]).some(error => error.error === 'CONDITION_LIMIT')).toBe(true)
    let nested: any = leaf
    for (let i = 0; i < 11; i++) nested = { operatorIdentifier: 'and', children: [nested] }
    property.repeater.fields[0].show_when.conditions = nested
    expect(validateRepeaterDependencies([property]).some(error => error.error === 'CONDITION_LIMIT')).toBe(true)
    property.repeater.fields[0].show_when = condition('category', 'select', 'א'.repeat(1001))
    expect(validateRepeaterDependencies([property]).some(error => error.error === 'INVALID_COMPARISON_VALUE')).toBe(true)
    expect(repeaterConditionOperators({ type: 'text' })).not.toContain('matches_regex')
    expect(repeaterConditionOperators({ type: 'text' })).not.toContain('exists_in_submissions')
  })

  it('preserves custom choices and scoped rules while enforcing hidden implies optional', () => {
    const property = group()
    property.repeater.fields[5].required = true
    const saved = normalizeRepeaterProperty(property)
    expect(saved.repeater.fields[3].allow_creation).toBe(true)
    expect(saved.repeater.fields[0].show_when).toEqual(property.repeater.fields[0].show_when)
    expect(saved.repeater.fields[5].required).toBe(false)
    expect(saved.repeater.version).toBe(2)
  })
})
