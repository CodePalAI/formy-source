import { CLIENT_ID } from './mcp-fixtures'

export const APPROVAL_ID = '01993000-0000-7000-8000-000000000004'
export const OPERATION_ID = '01993000-0000-7000-8000-000000000005'
export const APPROVAL_HANDOFF = 'a1'.repeat(32)
export const APPROVAL_DECISION = 'b2'.repeat(32)
export const PROPOSAL_HASH = 'c3'.repeat(32)
export const OPERATION = { operation_id: OPERATION_ID, operation_type: 'forms.fields.draft', operation_version: 1 }

export function authoringPreviewFixture() {
  return {
    kind: 'form_authoring', version: 1, operation_type: OPERATION.operation_type, operation_version: 1,
    target: { workspace_id: 42, form_id: 81, expected_revision: 9, title: 'טופס בדיקה', visibility: 'draft' },
    affected_field_ids: ['name'], referenced_field_ids: ['name'],
    changes: [{
      kind: 'field_updated', field_id: 'name', setting: null,
      facts: [{ name: 'name', before: { kind: 'text', text: 'שם קודם' }, after: { kind: 'text', text: 'שם מעודכן' } }],
    }],
    counts: { changes: 1, affected_fields: 1, settings: 0 },
    consequences: ['changes_form_presentation', 'preserves_existing_submissions'],
    cost: { kind: 'not_applicable' }, quota: [], effect: 'not_executed',
  }
}

export function approvalFixture(preview = authoringPreviewFixture()) {
  return {
    ...OPERATION, approval_id: APPROVAL_ID, proposal_hash: PROPOSAL_HASH, decision_token: APPROVAL_DECISION,
    expires_at: new Date(Date.now() + 15 * 60_000).toISOString(),
    decision_expires_at: new Date(Date.now() + 5 * 60_000).toISOString(),
    actor: { id: 7, name: 'משתמש בדיקה' },
    client: { id: CLIENT_ID, name: 'Example assistant <img src=x onerror=alert(1)>', metadata_trusted: false },
    preview, verification: { password_required: true, two_factor_required: false, passwordless_supported: false },
    effect: 'not_executed',
  }
}

export function operationReceiptFixture(state = 'queued') {
  return {
    ...OPERATION, state, total: 0, completed: 0, failed: 0, accepted: 0, uncertain: 0,
    cancel_requested: false, artifact_ids: [], outcomes: [], outcomes_truncated: false,
  }
}
