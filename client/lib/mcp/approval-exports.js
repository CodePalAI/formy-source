import { parseCalendarDate, parseTimestamp } from '../timestamps.js'
import { mcpError } from './errors.js'
import { assertShape as assert, closedRecord as record, boundedInteger as integer, boundedText as text, uniqueList, freeze, matchesEntire, assertJsonBudget, isMcpFieldReference as fieldId } from './closed-contract.js'

export const MCP_EXPORT_FIELD_TYPES = Object.freeze([
  'text', 'rich_text', 'date', 'url', 'phone_number', 'email', 'checkbox', 'select', 'multi_select',
  'matrix', 'repeater', 'number', 'computed', 'rating', 'scale', 'slider', 'files', 'signature', 'barcode',
  'nf-text', 'nf-page-break', 'nf-divider', 'nf-image', 'nf-video', 'nf-audio', 'nf-code',
  'radio', 'qrcode', 'password', 'toggle_switch', 'payment',
])
export const MCP_EXPORT_PROVENANCES = Object.freeze([
  'current_definition', 'archived_definition', 'submission_snapshot', 'current_fallback',
])
export const MCP_EXPORT_OPERATORS = Object.freeze(['eq', 'neq', 'lt', 'lte', 'gt', 'gte', 'is_null', 'is_missing'])
export const MCP_EXPORT_SCALARS = Object.freeze(['text', 'decimal', 'boolean', 'date', 'timestamp', 'null'])
const KEYS = [
  'kind', 'version', 'operation_type', 'operation_version', 'workspace_id', 'form_id', 'revision',
  'format', 'renderer_version', 'status', 'data_profile', 'field_ids', 'referenced_field_ids', 'definitions',
  'selection', 'captured_at', 'row_count', 'bytes', 'redacted_cells', 'snapshot', 'later_matches',
  'changed_sources', 'retention_seconds', 'retention_from', 'expires_no_later_than', 'effect',
]
const DATE = /^(?!0000)[0-9]{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12][0-9]|3[01])$/
const TIMESTAMP = /^(?!0000)[0-9]{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12][0-9]|3[01])T(?:[01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]Z$/
const OFFSET_TIMESTAMP = /^((?!0000)[0-9]{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12][0-9]|3[01])T(?:[01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9])(?:\.([0-9]{1,6}))?((?!-00:00)(?:Z|[+-](?:0[0-9]|1[0-3]):[0-5][0-9]|[+-]14:00))$/

function list(value, maximum, minimum = 0) {
  assert(Array.isArray(value) && value.length >= minimum && value.length <= maximum)
}

function timestamp(value) {
  assert(matchesEntire(value, TIMESTAMP))
  const date = parseTimestamp(value, { allowLegacy: false })
  assert(date !== null)
  return date.getTime()
}

function windowInstant(value) {
  assert(matchesEntire(value, OFFSET_TIMESTAMP))
  const [, base, fraction = '', zone] = OFFSET_TIMESTAMP.exec(value)
  const date = parseTimestamp(`${base}${zone}`, { allowLegacy: false })
  assert(date !== null)
  // Preserve the server's microsecond comparisons instead of rounding to JS milliseconds.
  return BigInt(date.getTime()) * 1000n + BigInt(fraction.padEnd(6, '0'))
}

function readScalar(value) {
  assert(value && MCP_EXPORT_SCALARS.includes(value.kind))
  record(value, value.kind === 'null' ? ['kind'] : ['kind', 'value'])
  switch (value.kind) {
    case 'null': return { kind: 'null' }
    case 'text': text(value.value, 256); break
    case 'decimal': assert(matchesEntire(value.value, /^-?(?:0|[1-9][0-9]{0,17})(?:\.[0-9]{1,6})?$/)); break
    case 'boolean': assert(typeof value.value === 'boolean'); break
    case 'date': assert(matchesEntire(value.value, DATE) && parseCalendarDate(value.value) !== null); break
    case 'timestamp': timestamp(value.value); break
  }
  return { kind: value.kind, value: value.value }
}

function readSelection(value) {
  assert(value && ['ids', 'query'].includes(value.kind))
  const hasWindow = Object.hasOwn(value, 'created_at')
  record(value, value.kind === 'ids'
    ? ['kind', 'submission_ids', 'order']
    : ['kind', 'filters', 'order', ...(hasWindow ? ['created_at'] : [])])
  list(value.order, 3)
  const order = value.order.map(item => {
    record(item, ['field_id', 'direction'])
    assert(fieldId(item.field_id) && ['asc', 'desc'].includes(item.direction))
    return { field_id: item.field_id, direction: item.direction }
  })
  if (value.kind === 'ids') {
    const ids = uniqueList(value.submission_ids, 500, id => integer(id, 1))
    assert(ids.length > 0)
    return { kind: 'ids', submission_ids: ids, order }
  }
  list(value.filters, 10)
  const filters = value.filters.map(filter => {
    assert(filter && MCP_EXPORT_OPERATORS.includes(filter.operator))
    const unary = ['is_null', 'is_missing'].includes(filter.operator)
    record(filter, unary ? ['operator', 'field_id'] : ['operator', 'field_id', 'value'])
    assert(fieldId(filter.field_id))
    return { operator: filter.operator, field_id: filter.field_id, ...(unary ? {} : { value: readScalar(filter.value) }) }
  })
  const selection = { kind: 'query', filters, order }
  if (hasWindow) {
    const window = value.created_at
    assert(window && typeof window === 'object')
    const keys = ['from', 'before'].filter(key => Object.hasOwn(window, key))
    assert(keys.length > 0)
    record(window, keys)
    const instants = keys.map(key => windowInstant(window[key]))
    assert(instants.length === 1 || instants[0] < instants[1])
    selection.created_at = Object.fromEntries(keys.map(key => [key, window[key]]))
  }
  return selection
}

function readDefinitions(value, references) {
  list(value, 200)
  const ids = new Set()
  function metadata(field, parent = null) {
    record(field, [
      'field_id', 'name', 'field_type', 'provenance', 'required', 'hidden', ...(parent === null ? ['children'] : []),
    ])
    assert(fieldId(field.field_id) && !ids.has(field.field_id) && references.includes(field.field_id))
    assert(parent === null ? !field.field_id.includes('::') : field.field_id.startsWith(`${parent}::`))
    ids.add(field.field_id)
    assert(MCP_EXPORT_FIELD_TYPES.includes(field.field_type) && MCP_EXPORT_PROVENANCES.includes(field.provenance)
      && typeof field.required === 'boolean' && typeof field.hidden === 'boolean')
    const result = {
      field_id: field.field_id, name: text(field.name, 500), field_type: field.field_type,
      provenance: field.provenance, required: field.required, hidden: field.hidden,
    }
    if (parent === null) {
      list(field.children, 70)
      assert(field.field_type === 'repeater' || field.children.length === 0)
      result.children = field.children.map(child => metadata(child, field.field_id))
    }
    return result
  }
  const definitions = value.map(field => metadata(field))
  assert(ids.size === references.length && references.every(id => ids.has(id)))
  return definitions
}

export function readMcpExportPreview(value, operationType, operationVersion) {
  if (value?.kind !== 'submission_export_snapshot' || value.version !== 1
    || operationType !== 'submissions.export' || operationVersion !== 1) throw mcpError('unsupported_preview')
  record(value, KEYS)
  assert(value.operation_type === operationType && value.operation_version === operationVersion
    && integer(value.workspace_id, 1) && integer(value.form_id, 1) && integer(value.revision, 1)
    && ['csv', 'json', 'xlsx'].includes(value.format) && value.renderer_version === 1 && value.status === 'completed'
    && value.data_profile === 'typed_submission_rows_v1' && value.snapshot === 'complete_immutable_capture'
    && value.later_matches === 'excluded' && value.changed_sources === 'refused'
    && value.retention_from === 'captured_at' && value.effect === 'not_executed')
  const fields = uniqueList(value.field_ids, 100, fieldId)
  const references = uniqueList(value.referenced_field_ids, 250, fieldId)
  assert(fields.length > 0 && references.length > 0)
  const selection = readSelection(value.selection)
  const used = new Set([...fields, ...selection.order.map(item => item.field_id), ...(selection.filters ?? []).map(item => item.field_id)])
  for (const id of used) if (id.includes('::')) used.add(id.split('::')[0])
  const expected = [...used].sort()
  assert(references.length === expected.length && references.every((id, index) => id === expected[index]))
  const definitions = readDefinitions(value.definitions, references)
  assert(integer(value.row_count, 0, 500) && integer(value.bytes, 1, 262144)
    && integer(value.redacted_cells, 0, 10000) && integer(value.retention_seconds, 1, 3600))
  assert(value.row_count > 0 || value.redacted_cells === 0)
  assert(selection.kind !== 'ids' || value.row_count === selection.submission_ids.length)
  assert(timestamp(value.expires_no_later_than) === timestamp(value.captured_at) + value.retention_seconds * 1000)
  const preview = {
    kind: 'submission_export_snapshot', version: 1, operation_type: operationType, operation_version: operationVersion,
    workspace_id: value.workspace_id, form_id: value.form_id, revision: value.revision,
    format: value.format, renderer_version: 1, status: 'completed', data_profile: 'typed_submission_rows_v1',
    field_ids: fields, referenced_field_ids: references, definitions, selection, captured_at: value.captured_at,
    row_count: value.row_count, bytes: value.bytes, redacted_cells: value.redacted_cells,
    snapshot: 'complete_immutable_capture', later_matches: 'excluded', changed_sources: 'refused',
    retention_seconds: value.retention_seconds, retention_from: 'captured_at',
    expires_no_later_than: value.expires_no_later_than, effect: 'not_executed',
  }
  assertJsonBudget(preview)
  return freeze(preview)
}
