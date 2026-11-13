import { describe, expect, it } from 'vitest'
import { readMcpApprovalPreview } from '~/lib/mcp/approval-previews.js'
import { readMcpExportPreview, MCP_EXPORT_FIELD_TYPES, MCP_EXPORT_PROVENANCES, MCP_EXPORT_OPERATORS } from '~/lib/mcp/approval-exports.js'
import { readMcpApproval, readMcpOperationReceipt } from '~/lib/mcp/approval-contracts.js'
import { jsonBytes } from '~/lib/mcp/closed-contract.js'
import { EXPORT_OPERATION, exportApprovalFixture, exportFieldFixture, exportIdsPreviewFixture, exportPreviewFixture } from '../utils/mcp-export-fixtures'
import { APPROVAL_ID, operationReceiptFixture } from '../utils/mcp-approval-fixtures'

const parse = value => readMcpApprovalPreview(value, 'submissions.export', 1)
function scalar(value) {
  const preview = exportPreviewFixture()
  preview.selection.filters[0].value = value
  return preview
}
function sized(bytes) {
  const preview = exportPreviewFixture()
  preview.field_ids = Array.from({ length: 80 }, (_, i) => `f${i}`)
  preview.referenced_field_ids = [...preview.field_ids].sort()
  preview.definitions = preview.field_ids.map(id => ({ ...exportFieldFixture(id), name: '' }))
  preview.selection = { kind: 'query', filters: [], order: [] }
  let remaining = bytes - jsonBytes(preview)
  for (const field of preview.definitions) {
    const length = Math.min(Math.floor(remaining / 2), 500)
    field.name = 'א'.repeat(length)
    remaining -= length * 2
    if (remaining === 1 && length < 500) {
      field.name += 'x'
      remaining -= 1
    }
  }
  expect(remaining).toBe(0)
  expect(jsonBytes(preview)).toBe(bytes)
  return preview
}

describe('Closed qualified submission-export snapshot v1', () => {
  it.each(['csv', 'json', 'xlsx'])('preserves the exact %s proposal without adding answers, destinations, artifacts or default fields', format => {
    const preview = { ...exportPreviewFixture(), format }
    const result = parse(preview)
    expect(result).toEqual(preview)
    expect(Object.keys(result)).toHaveLength(26)
    expect(result).not.toBe(preview)
    expect(Object.isFrozen(result.definitions[1].children[0])).toBe(true)
    expect(Object.isFrozen(result.selection.filters[0].value)).toBe(true)
    expect(result.field_ids).toEqual(['name', 'line_items::amount', 'attachment'])
    expect(result.referenced_field_ids).toContain('score')
    expect(result.field_ids).not.toContain('score')
    expect(result.renderer_version).toBe(1)
    expect(result.data_profile).toBe('typed_submission_rows_v1')
    expect(result.effect).toBe('not_executed')
  })

  it.each(['csv', 'json', 'xlsx'])('preserves %s requested ID order but binds its exact count, not the job effect count', format => {
    const preview = { ...exportIdsPreviewFixture(), format }
    expect(parse(preview)).toEqual(preview)
    expect(parse(preview).selection.submission_ids).toEqual([92, 91])
    expect(() => parse({ ...preview, row_count: 1 })).toThrow('invalid_response')
    const response = exportApprovalFixture()
    response.preview.format = format
    const bound = readMcpApproval(response, { approvalId: APPROVAL_ID, actorId: 7 })
    expect(bound.preview.format).toBe(format)
    expect(bound.operation_type).toBe('submissions.export')
    expect(bound.operation_version).toBe(1)
    expect(bound.preview.row_count).toBe(2)
    expect(readMcpOperationReceipt({ ...operationReceiptFixture('denied'), ...EXPORT_OPERATION }, bound, 'deny').total).toBe(0)
    expect(readMcpOperationReceipt({ ...operationReceiptFixture(), ...EXPORT_OPERATION, total: 1 }, bound, 'approve').total).toBe(1)
    expect(() => readMcpOperationReceipt({ ...operationReceiptFixture(), ...EXPORT_OPERATION, result: {} }, bound)).toThrow('invalid_response')
  })

  it.each(['csv', 'json', 'xlsx'])('keeps a zero-row %s query capture distinct from a no-op, with no fabricated redactions', format => {
    const preview = { ...exportPreviewFixture(), format, row_count: 0, redacted_cells: 0 }
    expect(parse(preview)).toEqual(preview)
    expect(parse(preview).effect).toBe('not_executed')
    expect(() => parse({ ...preview, redacted_cells: 1 })).toThrow('invalid_response')
    expect(() => parse({ ...preview, consequences: ['no_change'] })).toThrow('invalid_response')
  })

  it.each(Object.keys(exportPreviewFixture()))('requires the declared root member %s without defaults', key => {
    const preview = exportPreviewFixture()
    delete preview[key]
    expect(() => parse(preview)).toThrow()
  })

  it.each([
    ['kind', 'export'], ['kind', 'json'], ['version', 2], ['operation_type', 'artifacts.download'],
    ['operation_version', 2], ['workspace_id', '42'], ['form_id', 0], ['revision', true],
    ['revision', 9007199254740992], ['format', 'xls'], ['renderer_version', 2], ['status', 'partial'],
    ['data_profile', 'flat_csv'], ['snapshot', 'partial'], ['later_matches', 'included'],
    ['changed_sources', 'refreshed'], ['retention_from', 'approved_at'], ['effect', 'committed'],
    ['row_count', 501], ['row_count', -1], ['row_count', 1.5], ['row_count', NaN],
    ['bytes', 0], ['bytes', 262145], ['bytes', Infinity], ['bytes', '6144'],
    ['redacted_cells', -1], ['redacted_cells', 10001], ['retention_seconds', 0], ['retention_seconds', 3601],
    ['title', 'Invented form name'], ['answer_values', ['SENTINEL_ANSWER']],
    ['artifact_id', APPROVAL_ID], ['download_url', 'https://untrusted.example'], ['storage_path', '/private/export.csv'],
    ['source_digest', 'a'.repeat(64)], ['provider_secret', 'SENTINEL_PROVIDER_SECRET'],
  ])('rejects an unsupported, malformed or expanded root member %s=%j', (key, value) => {
    expect(() => parse({ ...exportPreviewFixture(), [key]: value })).toThrow()
  })

  it.each([
    null, undefined, '', 'XLSX', 'xlsx ', 'xlsx\n', 'xlsx\0', 'zip', 'pdf', 'xlsm',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ])('rejects unknown or normalized format variants without a fallback: %j', format => {
    expect(() => parse({ ...exportPreviewFixture(), format })).toThrow('invalid_response')
  })

  it.each([
    { version: 2 }, { operation_version: 2 }, { renderer_version: 2 },
    { data_profile: 'typed_submission_rows_v2' }, { status: 'partial' }, { effect: 'committed' },
    { content_type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
    { content_type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet; charset=utf-8' },
    { download_url: 'https://untrusted.example/export.xlsx' }, { answer_values: ['SENTINEL_ANSWER'] },
  ])('keeps XLSX limited to the same closed v1 review rather than a result or download: %j', patch => {
    expect(() => parse({ ...exportPreviewFixture(), format: 'xlsx', ...patch })).toThrow()
  })

  it('does not infer an operation/version when called without an exact bound declaration', () => {
    expect(() => readMcpExportPreview(exportPreviewFixture())).toThrow('unsupported_preview')
    expect(() => readMcpExportPreview(exportPreviewFixture(), 'submissions.export', 2)).toThrow('unsupported_preview')
    const response = exportApprovalFixture()
    response.operation_type = 'forms.trash'
    expect(() => readMcpApproval(response, { approvalId: APPROVAL_ID, actorId: 7 })).toThrow('unsupported_preview')
  })

  it.each([
    [], null, ['name', 'name'], ['line_items::amount\n'], ['line_items.amount'],
    [`${'a'.repeat(101)}::x`], Array.from({ length: 101 }, (_, i) => `f${i}`),
  ])('rejects empty, duplicate, altered or unbounded output field selection: %j', fields => {
    expect(() => parse({ ...exportPreviewFixture(), field_ids: fields })).toThrow('invalid_response')
  })

  it('requires the exact sorted union of output, filter, order and parent references, not just a superset', () => {
    for (const refs of [
      [], null, ['name'], exportPreviewFixture().referenced_field_ids.toReversed(),
      [...exportPreviewFixture().referenced_field_ids, 'unknown'],
      exportPreviewFixture().referenced_field_ids.filter(id => id !== 'line_items'),
      exportPreviewFixture().referenced_field_ids.filter(id => id !== 'score'),
    ]) expect(() => parse({ ...exportPreviewFixture(), referenced_field_ids: refs })).toThrow('invalid_response')
  })

  it.each(MCP_EXPORT_FIELD_TYPES)('accepts the qualified finite metadata type %s without interpreting its label', type => {
    const preview = exportPreviewFixture()
    preview.definitions[2].field_type = type
    expect(parse(preview).definitions[2].field_type).toBe(type)
  })

  it.each(MCP_EXPORT_PROVENANCES)('retains the explicit metadata source %s', provenance => {
    const preview = exportPreviewFixture()
    preview.definitions[2].provenance = provenance
    expect(parse(preview).definitions[2].provenance).toBe(provenance)
  })

  it.each([
    { name: null }, { name: '📝'.repeat(501) }, { name: '\ud800' }, { field_type: 'future' },
    { provenance: 'trusted_by_client' }, { required: 1 }, { hidden: null }, { children: null },
    { field_id: 'line_items::unknown' }, { credential: 'SENTINEL_SECRET' },
  ])('fails closed on malformed or expanded field metadata: %j', patch => {
    const preview = exportPreviewFixture()
    Object.assign(preview.definitions[2], patch)
    expect(() => parse(preview)).toThrow('invalid_response')
  })

  it('requires complete nonduplicated metadata and exact parent-qualified children', () => {
    const missing = exportPreviewFixture()
    missing.definitions.pop()
    expect(() => parse(missing)).toThrow('invalid_response')
    const duplicate = exportPreviewFixture()
    duplicate.definitions.push(duplicate.definitions[0])
    expect(() => parse(duplicate)).toThrow('invalid_response')
    for (const id of ['amount', 'different_group::amount']) {
      const preview = exportPreviewFixture()
      preview.definitions[1].children[0].field_id = id
      expect(() => parse(preview)).toThrow('invalid_response')
    }
    const nested = exportPreviewFixture()
    nested.definitions[1].children[0].children = []
    expect(() => parse(nested)).toThrow('invalid_response')
    const noGroup = exportPreviewFixture()
    noGroup.definitions[1].field_type = 'text'
    expect(() => parse(noGroup)).toThrow('invalid_response')
  })

  it('preserves empty labels and the exact Unicode boundary without fetching alternate names', () => {
    const preview = exportPreviewFixture()
    preview.definitions[2].name = ''
    preview.definitions[3].name = '📝'.repeat(500)
    expect(parse(preview)).toEqual(preview)
  })

  it.each([
    null, {}, { kind: 'all' }, { kind: 'ids', submission_ids: [], order: [] },
    { kind: 'ids', submission_ids: [1, 1], order: [] }, { kind: 'ids', submission_ids: ['1', 2], order: [] },
    { kind: 'ids', submission_ids: [1, 2], order: [], filters: [] },
    { kind: 'query', filters: [], order: [], cursor: 'SENTINEL' },
    { kind: 'query', filters: [], order: [], created_at: {} },
    { kind: 'query', filters: [], order: [], created_at: null },
    { kind: 'query', filters: [], order: [{ field_id: 'name', direction: 'random' }] },
  ])('rejects ambiguous or expanded selection variants: %j', selection => {
    expect(() => parse({ ...exportPreviewFixture(), selection })).toThrow('invalid_response')
  })

  it.each(MCP_EXPORT_OPERATORS)('renders the exact closed operator %s, with no value on unary predicates', operator => {
    const preview = exportPreviewFixture()
    const filter = { operator, field_id: 'score' }
    if (!['is_null', 'is_missing'].includes(operator)) filter.value = { kind: 'null' }
    preview.selection.filters = [filter]
    expect(parse(preview).selection.filters).toEqual([filter])
    filter.extra = 'SENTINEL'
    expect(() => parse(preview)).toThrow('invalid_response')
  })

  it.each([
    { kind: 'text', value: '' }, { kind: 'text', value: '<a href="javascript:alert(1)">literal</a>' },
    { kind: 'text', value: '📝'.repeat(256) }, { kind: 'decimal', value: '-0.000000' },
    { kind: 'decimal', value: '123456789012345678.000001' }, { kind: 'boolean', value: false },
    { kind: 'date', value: '2028-02-29' }, { kind: 'timestamp', value: '2028-02-29T23:59:59Z' }, { kind: 'null' },
  ])('preserves typed literals exactly, without parsing expressions or rounding: %j', value => {
    expect(parse(scalar(value)).selection.filters[0].value).toEqual(value)
  })

  it.each([
    null, {}, { kind: 'html', value: '<b>unsafe</b>' }, { kind: 'missing' }, { kind: 'integer', value: 1 },
    { kind: 'text', value: '📝'.repeat(257) }, { kind: 'text', value: '\ud800' }, { kind: 'boolean', value: 'false' },
    { kind: 'decimal', value: 1 }, { kind: 'decimal', value: '01' }, { kind: 'decimal', value: '1e3' },
    { kind: 'decimal', value: '0.0000001' }, { kind: 'decimal', value: '1\n' }, { kind: 'null', value: null },
    { kind: 'date', value: '2026-02-30' }, { kind: 'date', value: '0000-01-01' }, { kind: 'date', value: '2026-01-01\n' },
    { kind: 'timestamp', value: '2026-02-30T00:00:00Z' }, { kind: 'timestamp', value: '2026-01-01T24:00:00Z' },
    { kind: 'timestamp', value: '2026-01-01T00:00:00.1Z' }, { kind: 'timestamp', value: '2026-01-01T00:00:00+00:00' },
  ])('rejects unknown or malformed literal shapes: %j', value => {
    expect(() => parse(scalar(value))).toThrow('invalid_response')
  })

  it('enforces predicate and order bounds without treating extra conditions as optional', () => {
    const preview = exportPreviewFixture()
    preview.selection.filters = Array.from({ length: 10 }, () => structuredClone(preview.selection.filters[0]))
    preview.selection.order = Array.from({ length: 3 }, () => ({ field_id: 'name', direction: 'asc' }))
    expect(parse(preview)).toEqual(preview)
    preview.selection.filters.push(preview.selection.filters[0])
    expect(() => parse(preview)).toThrow('invalid_response')
    preview.selection.filters.pop()
    preview.selection.order.push(preview.selection.order[0])
    expect(() => parse(preview)).toThrow('invalid_response')
  })

  it('compares half-open time windows at exact microsecond precision and preserves offsets verbatim', () => {
    const preview = exportPreviewFixture()
    preview.selection.created_at = { from: '2026-04-01T00:00:00.123456+03:00', before: '2026-03-31T21:00:00.123457Z' }
    expect(parse(preview).selection.created_at).toEqual(preview.selection.created_at)
    preview.selection.created_at.before = '2026-03-31T21:00:00.123456Z'
    expect(() => parse(preview)).toThrow('invalid_response')
    preview.selection.created_at = { before: '2026-01-01T00:00:00Z' }
    expect(parse(preview).selection.created_at).toEqual(preview.selection.created_at)
  })

  it.each([
    '2026-02-30T00:00:00Z', '2026-01-01T24:00:00Z', '0000-01-01T00:00:00Z',
    '2026-01-01T00:00:00-00:00', '2026-01-01T00:00:00+14:01', '2026-01-01T00:00:00+15:00',
    '2026-01-01T00:00:00.1234567Z', '2026-01-01T00:00:00Z\n', '2026-01-01',
  ])('rejects a malformed window boundary %s', from => {
    const preview = exportPreviewFixture()
    preview.selection.created_at = { from }
    expect(() => parse(preview)).toThrow('invalid_response')
  })

  it('binds a canonical fixed lifetime to capture, not approval time or a supplied later deadline', () => {
    const preview = exportPreviewFixture()
    for (const expires of ['2030-01-01T01:00:01Z', '2030-01-01T00:59:59Z', '2030-01-01T01:00:00.000Z']) {
      expect(() => parse({ ...preview, expires_no_later_than: expires })).toThrow('invalid_response')
    }
    expect(() => parse({ ...preview, captured_at: '2030-01-01T00:00:00+00:00' })).toThrow('invalid_response')
  })

  it('keeps the real preview budget at 64 KiB, not the private export-plan budget', () => {
    const exact = sized(65536)
    expect(parse(exact)).toEqual(exact)
    expect(() => parse(sized(65537))).toThrow('invalid_response')
  })
})
