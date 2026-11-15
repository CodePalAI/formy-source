import { describe, expect, it } from 'vitest'
import { MCP_AUTHORING_CONSEQUENCES, MCP_AUTHORING_SETTINGS, readMcpApprovalPreview } from '~/lib/mcp/approval-previews.js'
import { OPERATION, authoringPreviewFixture } from '../utils/mcp-approval-fixtures'

const parse = value => readMcpApprovalPreview(value, OPERATION.operation_type, 1)
function withValue(value) {
  const preview = authoringPreviewFixture()
  preview.changes[0].facts[0].after = value
  return preview
}

function sized(bytes) {
  const preview = authoringPreviewFixture()
  preview.changes[0].facts = Array.from({ length: 7 }, (_, index) => ({
    name: `property-${index}`, before: { kind: 'absent' }, after: { kind: 'text', text: '' },
  }))
  let remaining = bytes - new TextEncoder().encode(JSON.stringify(preview)).length
  for (const fact of preview.changes[0].facts) {
    const length = Math.min(remaining, 10000)
    fact.after.text = 'x'.repeat(length)
    remaining -= length
  }
  expect(remaining).toBe(0)
  expect(new TextEncoder().encode(JSON.stringify(preview))).toHaveLength(bytes)
  return preview
}

describe('Closed form-authoring preview version 1', () => {
  it('accepts the qualified additive safety consequence without rewriting historical v1 previews or imposing array order', () => {
    const historical = authoringPreviewFixture()
    expect(parse(historical)).toEqual(historical)
    expect(parse(historical).consequences).not.toContain('standard_automated_safety_processing')
    const current = authoringPreviewFixture()
    current.consequences = [
      'preserves_existing_submissions', 'changes_future_submission_behavior',
      'standard_automated_safety_processing', 'changes_form_presentation',
    ]
    expect(parse(current)).toEqual(current)
    current.consequences.reverse()
    expect(parse(current).consequences).toEqual(current.consequences)
  })

  it('does not attach standard safety processing to an actual no-op', () => {
    const preview = authoringPreviewFixture()
    preview.affected_field_ids = []
    preview.referenced_field_ids = []
    preview.changes = []
    preview.counts = { changes: 0, affected_fields: 0, settings: 0 }
    preview.consequences = ['no_change']
    expect(parse(preview)).toEqual(preview)
    preview.consequences.push('standard_automated_safety_processing')
    expect(() => parse(preview)).toThrow('invalid_response')
    preview.consequences = ['standard_automated_safety_processing']
    expect(() => parse(preview)).toThrow('invalid_response')
  })

  it('keeps the unique consequence-list maximum at twelve despite the additive thirteenth enum member', () => {
    expect(MCP_AUTHORING_CONSEQUENCES).toHaveLength(13)
    const preview = authoringPreviewFixture()
    preview.target.visibility = 'public'
    preview.changes[0].kind = 'field_removed'
    preview.changes[0].facts[0].after = { kind: 'absent' }
    preview.quota = [{ resource: 'form_fields', delta: -1 }]
    preview.consequences = MCP_AUTHORING_CONSEQUENCES.filter(value => value !== 'no_change')
    expect(preview.consequences).toHaveLength(12)
    expect(parse(preview)).toEqual(preview)
    preview.consequences.push('standard_automated_safety_processing')
    expect(() => parse(preview)).toThrow('invalid_response')
    preview.consequences.pop()
    preview.consequences[0] = 'standard_automated_safety_processing'
    expect(() => parse(preview)).toThrow('invalid_response')
  })

  it('retains the exact qualified relative-position fact when a removal leaves the moved field at the same absolute index', () => {
    const preview = authoringPreviewFixture()
    preview.affected_field_ids = ['first', 'second']
    preview.referenced_field_ids = ['first', 'second', 'third']
    preview.changes = [
      { kind: 'field_removed', field_id: 'first', setting: null, facts: [
        { name: 'identity', before: { kind: 'text', text: 'first' }, after: { kind: 'absent' } },
      ] },
      { kind: 'field_moved', field_id: 'second', setting: null, facts: [
        { name: 'relative_position', before: { kind: 'integer', value: 0 }, after: { kind: 'integer', value: 1 } },
      ] },
    ]
    preview.counts = { changes: 2, affected_fields: 2, settings: 0 }
    preview.consequences.push('standard_automated_safety_processing', 'removes_definition_fields')
    preview.quota = [{ resource: 'form_fields', delta: -1 }]
    expect(parse(preview)).toEqual(preview)
    expect(parse(preview).changes[1].facts).toEqual(preview.changes[1].facts)
  })

  it.each(['forms.fields.draft', 'forms.settings.draft', 'forms.calculations.draft', 'forms.logic.draft'])('accepts only the exact registered change kind for %s', operation => {
    const preview = authoringPreviewFixture()
    preview.operation_type = operation
    const change = preview.changes[0]
    if (operation === 'forms.settings.draft') {
      change.kind = 'setting_changed'
      change.field_id = null
      change.setting = 'set_branding.color'
      preview.affected_field_ids = []
      preview.referenced_field_ids = []
      preview.counts.affected_fields = 0
      preview.counts.settings = 1
    }
    if (operation === 'forms.calculations.draft') change.kind = 'calculation_changed'
    if (operation === 'forms.logic.draft') change.kind = 'logic_changed'
    expect(readMcpApprovalPreview(preview, operation, 1)).toEqual(preview)
    change.kind = operation === 'forms.fields.draft' ? 'logic_changed' : 'field_updated'
    expect(() => readMcpApprovalPreview(preview, operation, 1)).toThrow('invalid_response')
  })

  it.each(MCP_AUTHORING_SETTINGS)('accepts the reviewed setting %s without an open-ended setting-path parser', setting => {
    const preview = authoringPreviewFixture()
    preview.operation_type = 'forms.settings.draft'
    preview.affected_field_ids = []
    preview.referenced_field_ids = []
    preview.changes[0] = { ...preview.changes[0], kind: 'setting_changed', field_id: null, setting }
    preview.counts = { changes: 1, affected_fields: 0, settings: 1 }
    expect(readMcpApprovalPreview(preview, preview.operation_type, 1)).toEqual(preview)
    preview.changes.push({ ...preview.changes[0] })
    preview.counts.changes = 2
    preview.counts.settings = 2
    expect(() => readMcpApprovalPreview(preview, preview.operation_type, 1)).toThrow('invalid_response')
  })

  it('preserves exact targets, revisions, count values, record order and grouped field identities', () => {
    const preview = authoringPreviewFixture()
    preview.affected_field_ids = ['group::amount', 'other::amount']
    preview.referenced_field_ids = ['group', 'group::amount', 'other', 'other::amount']
    preview.changes[0].field_id = 'group::amount'
    preview.changes.push({ ...preview.changes[0], field_id: 'other::amount' })
    preview.counts.affected_fields = 2
    preview.counts.changes = 2
    const result = parse(preview)
    expect(result).toEqual(preview)
    expect(result.affected_field_ids).toEqual(['group::amount', 'other::amount'])
    expect(result.referenced_field_ids).toEqual(['group', 'group::amount', 'other', 'other::amount'])
    expect(Object.isFrozen(result.target)).toBe(true)
    expect(result).not.toBe(preview)
  })

  it.each([
    { kind: 'absent' }, { kind: 'null' }, { kind: 'text', text: '' },
    { kind: 'text', text: '<img src=https://evil.example/pixel onerror=alert(1)>' },
    { kind: 'boolean', value: false }, { kind: 'integer', value: -9007199254740991 },
    { kind: 'decimal', value: '123456789012345678.000001' },
    { kind: 'decimal', value: '-0.000000' },
    { kind: 'references', values: [] }, { kind: 'references', values: ['items::amount'] },
    { kind: 'options', values: [] }, { kind: 'options', values: [{ id: 'option-1', name: '<script>plain text</script>' }] },
    { kind: 'lines', format: 'logic', values: ['field-a equals option-1', 'show field-b'] },
    { kind: 'lines', format: 'repeater', values: ['items::amount: number'] },
    { kind: 'lines', format: 'validation', values: ['Minimum: 1'] },
    { kind: 'lines', format: 'field_definition', values: ['field-a: text'] },
  ])('retains the exact typed value without evaluating, normalizing or dropping it: %j', value => {
    expect(parse(withValue(value)).changes[0].facts[0].after).toEqual(value)
  })

  it.each([
    { operation_type: 'forms.logic.draft' }, { operation_version: 2 }, { effect: 'executed' },
    { target: { ...authoringPreviewFixture().target, form_id: '81' } },
    { target: { ...authoringPreviewFixture().target, expected_revision: 0 } },
    { target: { ...authoringPreviewFixture().target, title: 'a'.repeat(256) } },
    { target: { ...authoringPreviewFixture().target, visibility: 'private' } },
    { target: { ...authoringPreviewFixture().target, url: 'https://evil.example' } },
    { affected_field_ids: ['name', 'name'] }, { affected_field_ids: ['name/child'] },
    { affected_field_ids: ['name\n'] }, { referenced_field_ids: [] },
    { referenced_field_ids: null }, { changes: {} },
    { counts: { changes: 0, affected_fields: 1, settings: 0 } },
    { counts: { changes: 1, affected_fields: 2, settings: 0 } },
    { counts: { changes: 1, affected_fields: 1, settings: 1 } },
    { consequences: ['send_all_messages'] }, { consequences: ['no_change'] },
    { cost: { kind: 'not_applicable', amount_minor: 0 } },
    { quota: [{ resource: 'form_fields', delta: 201 }] },
    { quota: [{ resource: 'form_fields', delta: '1' }] },
    { quota: [{ resource: 'credits', delta: 1 }] },
    { provider_secret: 'SENTINEL' },
  ])('rejects malformed, mismatched or expanded root contracts: %j', change => {
    expect(() => parse({ ...authoringPreviewFixture(), ...change })).toThrow('invalid_response')
  })

  it.each([
    null, {}, { kind: 'absent', value: null }, { kind: 'null', value: null },
    { kind: 'text' }, { kind: 'text', text: null }, { kind: 'text', text: 'a'.repeat(10001) },
    { kind: 'text', text: '\ud800' },
    { kind: 'boolean', value: 1 }, { kind: 'integer', value: '2' },
    { kind: 'integer', value: 0.5 }, { kind: 'integer', value: 9007199254740992 },
    { kind: 'decimal', value: '01' }, { kind: 'decimal', value: '1e3' }, { kind: 'decimal', value: '0.0000001' },
    { kind: 'decimal', value: '1\n' }, { kind: 'references', values: ['name\n'] },
    { kind: 'options', values: [{ id: 'group::child', name: 'Not a valid option ID' }] },
    { kind: 'options', values: [{ id: 'option\n', name: 'Not an exact ID' }] },
    { kind: 'options', values: [{ id: 'x', name: 'One' }, { id: 'x', name: 'Two' }] },
    { kind: 'options', values: [{ id: 'x', name: 'One', secret: 'SENTINEL' }] },
    { kind: 'references', values: ['items::amount', 'items::amount'] },
    { kind: 'lines', format: 'json', values: ['{"private":"SENTINEL"}'] },
    { kind: 'lines', format: 'logic', values: [] },
    { kind: 'lines', format: 'logic', values: ['a'.repeat(501)] },
  ])('rejects untyped, ambiguous, duplicate or out-of-bounds values: %j', value => {
    expect(() => parse(withValue(value))).toThrow('invalid_response')
  })

  it('does not provide a generic JSON, HTML, Markdown or link variant', () => {
    for (const kind of ['html', 'json', 'markdown', 'link', 'image', 'future']) {
      expect(() => parse(withValue({ kind, value: 'SENTINEL' }))).toThrow('unsupported_preview')
    }
  })

  it('rejects unknown change/fact keys and missing nullable fields instead of filling defaults', () => {
    const preview = authoringPreviewFixture()
    delete preview.changes[0].setting
    expect(() => parse(preview)).toThrow('invalid_response')
    preview.changes[0].setting = null
    preview.changes[0].facts[0].response_capture = 'SENTINEL'
    expect(() => parse(preview)).toThrow('invalid_response')
  })

  it('accepts exact empty lists as none, never as unbounded fields or implied recipients', () => {
    const preview = authoringPreviewFixture()
    preview.affected_field_ids = []
    preview.referenced_field_ids = []
    preview.changes = []
    preview.counts = { changes: 0, affected_fields: 0, settings: 0 }
    preview.consequences = ['no_change']
    const result = parse(preview)
    expect(result.affected_field_ids).toEqual([])
    expect(result.referenced_field_ids).toEqual([])
    expect(result.changes).toEqual([])
    expect(result.cost).toEqual({ kind: 'not_applicable' })
    expect(result).not.toHaveProperty('recipients')
  })

  it('checks the actual 64-KiB byte boundary without silently truncating supported facts', () => {
    const exact = sized(65536)
    expect(parse(exact)).toEqual(exact)
    expect(() => parse(sized(65537))).toThrow('invalid_response')
  })

  it('counts Unicode line-separator escaping exactly like the qualified server serializer', () => {
    const preview = sized(65531)
    const value = preview.changes[0].facts[0].after
    value.text = '\u2028' + value.text.slice(1)
    expect(new TextEncoder().encode(JSON.stringify(preview))).toHaveLength(65533)
    expect(parse(preview)).toEqual(preview)
    value.text = '\u2028\u2029' + value.text.slice(2)
    expect(new TextEncoder().encode(JSON.stringify(preview))).toHaveLength(65535)
    expect(() => parse(preview)).toThrow('invalid_response')
  })

  it('enforces the exact 10,000-node budget even when the complete JSON is below 64 KiB', () => {
    function nodes(value) {
      if (Array.isArray(value)) return 1 + value.reduce((count, item) => count + nodes(item), 0)
      if (value && typeof value === 'object') return 1 + Object.entries(value).reduce((count, [key, item]) => count + nodes(key) + nodes(item), 0)
      return 1
    }
    function atLimit(limit) {
      const preview = authoringPreviewFixture()
      preview.referenced_field_ids.push(...Array.from({ length: 200 }, (_, index) => `f${index}`))
      preview.changes[0].facts = Array.from({ length: 11 }, (_, index) => ({
        name: `property-${index}`,
        before: index < 3 ? { kind: 'references', values: [] } : {
          kind: 'options', values: Array.from({ length: 100 }, (_, index) => ({ id: `o${index}`, name: 'old' })),
        },
        after: { kind: 'options', values: Array.from({ length: 100 }, (_, index) => ({ id: `o${index}`, name: 'new' })) },
      }))
      let remaining = limit - nodes(preview)
      expect(remaining).toBeGreaterThanOrEqual(0)
      expect(remaining).toBeLessThanOrEqual(600)
      for (const fact of preview.changes[0].facts.slice(0, 3)) {
        const length = Math.min(200, remaining)
        fact.before.values = Array.from({ length }, (_, index) => `f${index}`)
        remaining -= length
      }
      expect(nodes(preview)).toBe(limit)
      expect(new TextEncoder().encode(JSON.stringify(preview)).length).toBeLessThan(65536)
      return preview
    }
    const exact = atLimit(10000)
    expect(parse(exact)).toEqual(exact)
    expect(() => parse(atLimit(10001))).toThrow('invalid_response')
  })

  it('checks code-point limits and UTF-8 size without corrupting localized text', () => {
    const value = { kind: 'text', text: 'א📝'.repeat(5000) }
    expect(parse(withValue(value)).changes[0].facts[0].after).toEqual(value)
  })

  it('accepts the exact shared composite field limit without normalizing a child into a bare ID', () => {
    const value = { kind: 'references', values: [`${'a'.repeat(100)}::${'b'.repeat(100)}`] }
    expect(parse(withValue(value)).changes[0].facts[0].after).toEqual(value)
    value.values[0] += 'c'
    expect(() => parse(withValue(value))).toThrow('invalid_response')
  })

  it.each(['field_added', 'field_duplicated', 'field_removed'])('requires exact absent tags, quota delta and consequences for %s', kind => {
    const preview = authoringPreviewFixture()
    const change = preview.changes[0]
    change.kind = kind
    const removed = kind === 'field_removed'
    if (removed) {
      change.facts[0].after = { kind: 'absent' }
      preview.consequences.push('removes_definition_fields')
    } else change.facts[0].before = { kind: 'absent' }
    preview.quota = [{ resource: 'form_fields', delta: removed ? -1 : 1 }]
    expect(parse(preview)).toEqual(preview)
    preview.quota = []
    expect(() => parse(preview)).toThrow('invalid_response')
    preview.quota = [{ resource: 'form_fields', delta: removed ? -1 : 1 }]
    if (removed) change.facts[0].after = { kind: 'text', text: 'still present' }
    else change.facts[0].before = { kind: 'null' }
    expect(() => parse(preview)).toThrow('invalid_response')
  })

  it.each(['public', 'closed'])('requires the non-draft consequence for a changed %s form', visibility => {
    const preview = authoringPreviewFixture()
    preview.target.visibility = visibility
    expect(() => parse(preview)).toThrow('invalid_response')
    preview.consequences.push('changes_live_form')
    expect(parse(preview)).toEqual(preview)
  })

  it('rejects duplicate changes, duplicate fact labels and unchanged before/after values', () => {
    const preview = authoringPreviewFixture()
    preview.changes.push(structuredClone(preview.changes[0]))
    preview.counts.changes = 2
    expect(() => parse(preview)).toThrow('invalid_response')
    preview.changes.pop()
    preview.counts.changes = 1
    preview.changes[0].facts.push(structuredClone(preview.changes[0].facts[0]))
    expect(() => parse(preview)).toThrow('invalid_response')
    preview.changes[0].facts.pop()
    preview.changes[0].facts[0].after = structuredClone(preview.changes[0].facts[0].before)
    expect(() => parse(preview)).toThrow('invalid_response')
  })
})
