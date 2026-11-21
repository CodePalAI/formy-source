import { approvalFixture, OPERATION_ID } from './mcp-approval-fixtures'

export const EXPORT_OPERATION = { operation_id: OPERATION_ID, operation_type: 'submissions.export', operation_version: 1 }

export function exportFieldFixture(field_id = 'name', field_type = 'text') {
  return {
    field_id, name: field_id, field_type, provenance: 'current_definition',
    required: false, hidden: false, children: [],
  }
}

export function exportPreviewFixture() {
  const amount = exportFieldFixture('line_items::amount', 'number')
  const { children: _children, ...child } = amount
  return {
    kind: 'submission_export_snapshot', version: 1,
    operation_type: EXPORT_OPERATION.operation_type, operation_version: 1,
    workspace_id: 42, form_id: 81, revision: 9, format: 'csv', renderer_version: 1,
    status: 'completed', data_profile: 'typed_submission_rows_v1',
    field_ids: ['name', 'line_items::amount', 'attachment'],
    referenced_field_ids: ['attachment', 'line_items', 'line_items::amount', 'name', 'score'],
    definitions: [
      exportFieldFixture('attachment', 'files'),
      { ...exportFieldFixture('line_items', 'repeater'), children: [{ ...child, provenance: 'archived_definition' }] },
      { ...exportFieldFixture('name'), name: 'שם' },
      exportFieldFixture('score', 'number'),
    ],
    selection: {
      kind: 'query',
      filters: [{ operator: 'gte', field_id: 'score', value: { kind: 'decimal', value: '123456789012345678.000001' } }],
      order: [{ field_id: 'name', direction: 'desc' }],
      created_at: { from: '2026-07-01T00:00:00Z', before: '2026-08-01T00:00:00Z' },
    },
    captured_at: '2030-01-01T00:00:00Z', row_count: 2, bytes: 6144, redacted_cells: 1,
    snapshot: 'complete_immutable_capture', later_matches: 'excluded', changed_sources: 'refused',
    retention_seconds: 3600, retention_from: 'captured_at',
    expires_no_later_than: '2030-01-01T01:00:00Z', effect: 'not_executed',
  }
}

export function exportIdsPreviewFixture() {
  const preview = exportPreviewFixture()
  return {
    ...preview,
    selection: { kind: 'ids', submission_ids: [92, 91], order: [] },
    referenced_field_ids: preview.referenced_field_ids.filter(id => id !== 'score'),
    definitions: preview.definitions.filter(field => field.field_id !== 'score'),
  }
}

export function exportApprovalFixture(retentionSeconds = 3600) {
  const preview = exportPreviewFixture()
  const captured = Math.floor(Date.now() / 1000) * 1000
  preview.captured_at = new Date(captured).toISOString().replace('.000Z', 'Z')
  preview.retention_seconds = retentionSeconds
  preview.expires_no_later_than = new Date(captured + retentionSeconds * 1000).toISOString().replace('.000Z', 'Z')
  return { ...approvalFixture(preview), ...EXPORT_OPERATION }
}
