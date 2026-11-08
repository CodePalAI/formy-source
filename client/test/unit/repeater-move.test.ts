import { describe, expect, it } from 'vitest'
import { prepareFieldMoveToRepeater, shouldIgnoreTopLevelDragUpdate } from '~/lib/forms/repeater-move.js'
import { REPEATER_MAX_CHILD_FIELDS, repeaterPlanFieldCount } from '~/lib/forms/repeater.js'

const field = (id = 'source', overrides = {}) => ({ id, type: 'text', name: id, ...overrides })
const list = (id = 'items', fields: unknown[] = [], overrides = {}) => ({
  id, type: 'repeater', name: id, max_entries: 20, repeater: { fields }, ...overrides,
})
const condition = (id: string, scope = 'form', repeaterId?: string, value: unknown = 'yes') => ({
  identifier: id,
  value: {
    property_meta: { id, type: 'text', scope, ...(repeaterId ? { repeater_id: repeaterId } : {}) },
    operator: 'equals',
    value,
  },
})
const showWhen = (tree: unknown) => ({ version: 1, conditions: tree })
const move = (form: object, options = {}) => prepareFieldMoveToRepeater(form, 'source', 'items', options)
const codes = (result: ReturnType<typeof move>) => result.blockers.map(issue => issue.code)

describe('safe top-level to repeater moves', () => {
  it('uses the original drop target rather than hit-testing already restored drag DOM', () => {
    expect(shouldIgnoreTopLevelDragUpdate({
      originalEvent: {
        type: 'drop', clientX: 10, clientY: 10,
        target: {
          closest: () => null,
          ownerDocument: { elementFromPoint: () => ({ closest: () => ({}) }) },
        },
      },
    })).toBe(false)
  })

  it('preserves identity, supported settings and options without mutating the source', () => {
    const source = field('source', {
      type: 'select',
      name: 'תת סעיף עם שם ארוך',
      required: true,
      allow_creation: true,
      placeholder: 'בחירה',
      help: 'הסבר',
      select: { options: [{ id: 'zero', name: '0' }, { id: 'false', name: 'false' }] },
    })
    const form = { properties: [source, list()], removed_properties: [field('old')] }
    const before = structuredClone(form)
    const result = move(form)

    expect(result.ok).toBe(true)
    expect(result.properties.map(item => item.id)).toEqual(['items'])
    expect(result.properties[0].repeater.fields).toEqual([source])
    expect(result.properties[0].repeater.fields[0]).not.toBe(source)
    expect(form).toEqual(before)
    expect(result.properties[0].repeater.version).toBe(2)
  })

  it('counts a move as one field, even at a plan quota', () => {
    const form = {
      workspace: { limits: { fields_per_form: 3 } },
      properties: [field(), list('items', [field('existing')])],
    }
    const result = move(form)
    expect(result.ok).toBe(true)
    const count = (properties: unknown[]) => properties.reduce((sum, item) => sum + repeaterPlanFieldCount(item), 0)
    expect(count(result.properties)).toBe(count(form.properties))
  })

  it.each(['text', 'email', 'phone_number'])('clears browser saving when moving a %s field into a repeater', (type) => {
    const source = field('source', { type, remember_on_device: true })
    const form = { properties: [source, list()] }
    const before = structuredClone(form)
    const result = move(form)

    expect(result.ok).toBe(true)
    expect(result.properties[0].repeater.fields[0]).toEqual(field('source', { type }))
    expect(result.properties[0].repeater.fields[0]).not.toHaveProperty('remember_on_device')
    expect(form).toEqual(before)
  })

  it('keeps browser saving enabled on the source when another setting blocks the move', () => {
    const source = field('source', { remember_on_device: true, width: '1/2' })
    const form = { properties: [source, list()] }
    const before = structuredClone(form)
    const result = move(form)

    expect(result.ok).toBe(false)
    expect(result.properties).toBeUndefined()
    expect(form).toEqual(before)
    expect(source.remember_on_device).toBe(true)
  })

  it('includes canonical inspector defaults without overwriting configured list settings', () => {
    const target = list()
    const result = move({ properties: [field(), target] })
    expect(result.properties[0]).toMatchObject({
      width: 'full', ai_locked: false, min_entries: 1, max_entries: 20,
      add_label: 'הוספת פריט', entry_label: 'פריט',
    })
    expect(target).not.toHaveProperty('width')
    const configured = list('items', [], {
      min_entries: 0, max_entries: 5, width: '1/2', ai_locked: true,
      add_label: 'Add a receipt', entry_label: 'Receipt',
    })
    expect(move({ properties: [field(), configured] }).properties[0]).toMatchObject({
      min_entries: 0, max_entries: 5, width: '1/2', ai_locked: true,
      add_label: 'Add a receipt', entry_label: 'Receipt',
    })
  })

  it.each(['repeater', 'files', 'payment', 'signature', 'matrix', 'multi_select', 'nf-text'])(
    'refuses %s without removing or converting it',
    (type) => {
      const form = { properties: [field('source', { type }), list()] }
      const before = structuredClone(form)
      expect(codes(move(form))).toContain('type')
      expect(form).toEqual(before)
    },
  )

  it.each([
    ['validation', { error_conditions: { conditions: condition('other') } }],
    ['generates_uuid', true],
    ['file_upload', true],
    ['allow_other', true],
    ['without_dropdown', true],
    ['suggest_past_answers', true],
    ['ai_locked', true],
    ['new_unsupported_feature', { enabled: true }],
  ])('names unsupported configured %s rather than silently sanitizing it', (setting, value) => {
    const result = move({ properties: [field('source', { [setting]: value }), list()] })
    expect(result.ok).toBe(false)
    expect(result.blockers).toContainEqual(expect.objectContaining({ code: 'setting', name: 'source', setting }))
  })

  it('refuses active option conditions and scores', () => {
    const result = move({ properties: [
      field('source', { type: 'select', select: { options: [{ name: 'Yes', conditions: condition('other'), score: 5 }] } }),
      list(),
    ] })
    expect(result.blockers).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'setting', setting: 'select.conditions' }),
      expect.objectContaining({ code: 'setting', setting: 'select.score' }),
    ]))
  })

  it('ignores only inert top-level defaults and retains meaningful zero/false values', () => {
    const result = move({ properties: [
      field('source', { type: 'number', hidden: true, prefill: 0, min_value: 0, disabled: false, generates_uuid: false, remember_on_device: false }),
      list(),
    ] })
    expect(result.ok).toBe(true)
    expect(result.properties[0].repeater.fields[0]).toMatchObject({ prefill: 0, min_value: 0 })
    expect(result.properties[0].repeater.fields[0]).not.toHaveProperty('generates_uuid')
    expect(result.properties[0].repeater.fields[0]).not.toHaveProperty('remember_on_device')
    const checkbox = move({ properties: [field('source', { type: 'checkbox', prefill: false }), list()] })
    expect(checkbox.properties[0].repeater.fields[0].prefill).toBe(false)
  })

  it.each([
    ['multi_lines', true],
    ['use_toggle_switch', true],
    ['prefill', 0],
    ['prefill', 'Default answer'],
    ['width', '1/2'],
  ])('refuses retained-but-not-rendered %s instead of silently changing its behavior', (setting, value) => {
    const source = field('source', { [setting]: value })
    const result = move({ properties: [source, list()] })
    expect(result.ok).toBe(false)
    expect(result.blockers).toContainEqual(expect.objectContaining({ code: 'setting', setting }))
    expect(source[setting]).toBe(value)
  })

  it('checks capacity and both active and archived scoped identities', () => {
    expect(codes(move({ properties: [
      field(), list('items', Array.from({ length: REPEATER_MAX_CHILD_FIELDS }, (_, index) => field(`c${index}`))),
    ] }))).toContain('capacity')
    expect(codes(move({ properties: [field(), list('items', [field()])] }))).toContain('collision')
    expect(codes(move({ properties: [field(), list('items', [], {
      repeater: { fields: [], removed_fields: [field()] },
    })] }))).toContain('collision')
  })

  it.each([
    { type: 'select', select: { options: {} } },
    { type: 'select', select: { options: [null] } },
    { type: 'select', select: { options: [{ name: {} }] } },
    { type: 'select', select: { options: [{ name: ' ' }] } },
    { type: 'computed', formula: { value: '{other}' } },
    { type: 'computed', formula: 12 },
    { required: 'yes' },
    { min_value: 'not a number' },
    { min_value: 10, max_value: 1 },
    { name: {} },
  ])('refuses malformed source settings without throwing or mutating: %j', (settings) => {
    const form = { properties: [field('source', settings), list()] }
    const before = structuredClone(form)
    expect(move(form).ok).toBe(false)
    expect(form).toEqual(before)
  })

  it.each([
    { repeater: { fields: {} } },
    { repeater: { fields: [null] } },
    { repeater: { fields: [{ type: 'text', name: 'Missing id' }] } },
    { repeater: { fields: [], removed_fields: { source: field() } } },
    { min_entries: 21, max_entries: 20 },
    { min_entries: -1 },
  ])('refuses malformed destination settings without throwing: %j', (settings) => {
    expect(move({ properties: [field(), list('items', [], settings)] }).ok).toBe(false)
  })

  it('does not throw on a malformed other list or integration inventory', () => {
    expect(move({ properties: [field(), list(), list('other', [], { repeater: { fields: {} } })] }).ok).toBe(false)
    const form = { id: 1, properties: [field(), list()] }
    expect(codes(move(form, { integrations: {} }))).toContain('dependencies')
    expect(codes(move(form, { integrations: [null] }))).toContain('dependencies')
  })

  it('blocks named top-level formulas, conditions and mentions', () => {
    const result = move({ properties: [
      field('source', { type: 'number' }), list(),
      field('total', { name: 'Total', type: 'computed', formula: '{source} * -1' }),
      field('conditional', { name: 'Conditional', logic: { conditions: condition('source') } }),
      field('help', { name: 'Help', help: '<span mention-field-id="source">Amount</span>' }),
    ] })
    expect(result.blockers).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'formula', name: 'Total' }),
      expect.objectContaining({ code: 'condition', name: 'Conditional' }),
      expect.objectContaining({ code: 'consumer', name: 'Help' }),
    ]))
  })

  it('also checks field-reference comparison values and form-level completion content', () => {
    const result = move({
      properties: [
        field(), list(),
        field('conditional', { logic: { conditions: condition('other', 'form', undefined,
          '<span mention="true" mention-field-id=\'source\'>Answer</span>') } }),
      ],
      submitted_text: '<span mention-field-id="source">Answer</span>',
      custom_code: '<script>readField("source")</script>',
      computed_variables: [{ id: 'var', name: 'Named variable', formula: '{source}' }],
    })
    expect(codes(result)).toContain('condition')
    expect(codes(result)).toContain('form_setting')
    expect(result.blockers).toContainEqual(expect.objectContaining({ setting: 'custom_code' }))
    expect(result.blockers).toContainEqual(expect.objectContaining({ name: 'Named variable', code: 'formula' }))
  })

  it('fails closed until saved-form integrations are available, including paused consumers', () => {
    const form = { id: 123, properties: [field(), list()] }
    expect(codes(move(form))).toContain('dependencies')
    expect(move(form, { integrations: [] }).ok).toBe(true)
    expect(codes(move({ ...form, integrations: [] }, { integrations: undefined }))).toContain('dependencies')
    const result = move(form, { integrations: [
      { id: 1, name: 'Accounts', integration_id: 'morning', status: 'paused', data: { mapping: { amount: { field_id: 'source' } } } },
      { id: 2, name: 'Owner email', integration_id: 'email', data: { send_to: '<span mention-field-id="source">Email</span>' } },
    ] })
    expect(result.blockers).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'integration', name: 'Accounts' }),
      expect.objectContaining({ code: 'integration', name: 'Owner email' }),
    ]))
  })

  it.each(['google_sheets', 'google_sheets_v2'])(
    'ignores historical %s column ownership without changing it or treating literal comparisons as references',
    (integrationType) => {
      const integration = {
        integration_id: integrationType,
        data: {
          repeater_field_id: 'items',
          columns: [{ id: 'source' }, { id: 'retired', retired_id: 'source' }],
          column_ownership: { source: { field_id: 'source' } },
          columns_signature: 'source',
        },
        logic: { operatorIdentifier: 'and', children: [condition('other', 'form', undefined, 'source')] },
        payload: { schema: { properties: [field()], removed_properties: [field()] } },
        projection: { columns: [{ id: 'source' }], column_ownership: { source: 1 } },
      }
      const before = structuredClone(integration)
      const result = move({ id: 1, properties: [field(), list(), field('other')] }, { integrations: [integration] })

      expect(result.ok).toBe(true)
      expect(integration).toEqual(before)
    },
  )

  describe.each(['google_sheets', 'google_sheets_v2'])('%s live selectors', (integrationType) => {
    it.each([
      ['driving group', { repeater_field_id: 'source' }],
      ['scalar mapping', { mapping: { amount: { field_id: 'source' } } }],
      ['nested columns mapping', { mapping: { columns: [{ id: 'source' }] } }],
      ['nested ownership mapping', { mapping: { column_ownership: { source: 1 } } }],
      ['nested signature mapping', { mapping: { columns_signature: 'source' } }],
      ['unknown migration mapping', { migration: { field_id: 'source' } }],
      ['unknown payload mapping', { payload: { field_id: 'source' } }],
    ])('still blocks a %s rather than exempting the whole connection', (_name, data) => {
      const integration = { integration_id: integrationType, name: 'Budget sheet', data }
      const before = structuredClone(integration)
      const result = move({ properties: [field(), list()] }, { integrations: [integration] })

      expect(result.ok).toBe(false)
      expect(result.blockers).toContainEqual(expect.objectContaining({ code: 'integration', name: 'Budget sheet' }))
      expect(integration).toEqual(before)
    })
  })

  describe.each(['google_sheets', 'google_sheets_v2', 'email'])('%s live delivery conditions', (integrationType) => {
    it.each([
      ['left operand', condition('source')],
      ['field-reference comparison', condition('other', 'form', undefined, {
        field_ref: { id: 'source', type: 'text', scope: 'form' },
      })],
      ['mention comparison', condition('other', 'form', undefined, '<span mention-field-id="source">Answer</span>')],
    ])('blocks a paused connection with the moving field in the %s', (_name, leaf) => {
      const integration = {
        integration_id: integrationType,
        name: 'Conditional delivery',
        status: 'inactive',
        data: {},
        logic: {
          operatorIdentifier: 'and',
          children: [{ operatorIdentifier: 'or', children: [leaf] }],
        },
      }
      const before = structuredClone(integration)
      const result = move({ properties: [field(), list(), field('other')] }, { integrations: [integration] })

      expect(result.ok).toBe(false)
      expect(result.blockers).toContainEqual(expect.objectContaining({
        code: 'integration', name: 'Conditional delivery',
      }))
      expect(integration).toEqual(before)
    })
  })

  it.each(['email', 'google_sheets_unknown'])('does not exempt %s data that only looks like Sheets history', (integrationType) => {
    const result = move({ properties: [field(), list()] }, { integrations: [{
      integration_id: integrationType,
      data: { columns: [{ id: 'source' }], column_ownership: { source: 1 } },
    }] })
    expect(codes(result)).toContain('integration')
  })

  it('keeps unambiguous target child formulas referring to the new sibling', () => {
    const result = move({ properties: [
      field('source', { type: 'number' }),
      list('items', [field('negative', { type: 'computed', formula: '-{source}' })]),
    ] })
    expect(result.ok).toBe(true)
    expect(result.properties[0].repeater.fields[0].formula).toBe('-{source}')
  })

  it('remaps both operands of target-child conditions to explicit item scope', () => {
    const source = field()
    const rootReference = { id: 'source', type: 'text', scope: 'form' }
    const child = field('dependent', {
      show_when: showWhen(condition('source', 'form', undefined, { field_ref: rootReference })),
    })
    const form = { properties: [source, list('items', [child])] }
    const result = move(form)
    expect(result.ok).toBe(true)
    const movedCondition = result.properties[0].repeater.fields[0].show_when.conditions.value
    expect(movedCondition.property_meta).toMatchObject({ id: 'source', scope: 'item', repeater_id: 'items' })
    expect(movedCondition.value.field_ref).toEqual({ ...rootReference, scope: 'item', repeater_id: 'items' })
    expect(child.show_when.conditions.value.property_meta.scope).toBe('form')
  })

  it('does not confuse a same-id sibling in another list with a top-level scalar consumer', () => {
    const result = move({ properties: [
      field(), list(),
      list('other', [
        field(),
        field('dependent', { show_when: showWhen(condition('source', 'item', 'other')) }),
        field('computed', { type: 'computed', formula: '{source} + 1' }),
      ]),
    ] })
    expect(result.ok).toBe(true)
  })

  it('blocks explicit form references from another list even when a same-id sibling exists', () => {
    const result = move({ properties: [
      field(), list(),
      list('other', [field(), field('dependent', { show_when: showWhen(condition('source')) })]),
    ] })
    expect(result.ok).toBe(false)
    expect(result.blockers).toContainEqual(expect.objectContaining({ fieldId: 'dependent', repeaterId: 'other' }))
  })

  it('refuses to rebind a moving formula to an unrelated target sibling', () => {
    const result = move({ properties: [
      field('source', { type: 'computed', formula: '{amount} * 2' }),
      field('amount', { type: 'number', name: 'Invoice amount' }),
      list('items', [field('amount', { type: 'number', name: 'Line amount' })]),
    ] })
    expect(result.blockers).toContainEqual(expect.objectContaining({ code: 'reference', referenceName: 'Invoice amount' }))
  })

  it('converts only an unambiguous legacy show rule and scopes its comparison value', () => {
    const source = field('source', {
      hidden: true,
      logic: {
        actions: ['show-block'],
        conditions: condition('category', 'form', undefined, '<span mention-field-id="match">Match</span>'),
      },
    })
    const result = move({ properties: [source, field('category'), field('match'), list()] })
    expect(result.ok).toBe(true)
    const moved = result.properties.find(field => field.id === 'items').repeater.fields[0]
    expect(moved.hidden).toBe(false)
    expect(moved).not.toHaveProperty('logic')
    expect(moved.show_when.version).toBe(1)
    expect(moved.show_when.conditions.value.value).toEqual({ field_ref: { id: 'match', type: 'text', scope: 'form' } })
    expect(source.hidden).toBe(true)
  })

  it('does not invent an inverse for unsupported legacy logic actions', () => {
    const result = move({ properties: [
      field('source', { logic: { actions: ['hide-block'], conditions: condition('category') } }),
      field('category'), list(),
    ] })
    expect(result.blockers).toContainEqual(expect.objectContaining({ code: 'setting', setting: 'logic' }))
  })

  it('checks newly scoped dependency validity before returning a schema', () => {
    const result = move({ properties: [
      field(),
      list('items', [
        field('a', { type: 'computed', formula: '{b}' }),
        field('b', { type: 'computed', formula: '{a}' }),
      ]),
    ] })
    expect(result.ok).toBe(false)
    expect(codes(result)).toContain('reference')
    expect(result.properties).toBeUndefined()
  })

  it('leaves all historical top-level answers and archived definitions at their original path', () => {
    const submission = { source: 'old value', items: [{ existing: 'old item' }] }
    const form = { properties: [field(), list('items', [field('existing')])], removed_properties: [field('retired')] }
    const result = move(form)
    expect(result.ok).toBe(true)
    expect(submission).toEqual({ source: 'old value', items: [{ existing: 'old item' }] })
    expect(form.removed_properties).toEqual([field('retired')])
    expect(result.properties[0].repeater.fields[1]).not.toHaveProperty('prefill')
  })
})
