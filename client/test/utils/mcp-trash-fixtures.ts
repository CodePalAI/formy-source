import { approvalFixture, OPERATION_ID } from './mcp-approval-fixtures'

export const TRASH_OPERATION = { operation_id: OPERATION_ID, operation_type: 'forms.trash', operation_version: 1 }

export function trashPreviewFixture() {
  return {
    kind: 'form_lifecycle', version: 1, operation_type: 'forms.trash', operation_version: 1,
    variant: 'trash',
    targets: [
      { workspace_id: 42, form_id: 81, expected_revision: 9, title: 'טופס להעברה לאשפה', visibility: 'public', transition: 'trash' },
      { workspace_id: 42, form_id: 82, expected_revision: 12, title: 'טופס שכבר באשפה', visibility: 'closed', transition: 'no_op' },
    ],
    counts: { targets: 2, changes: 1, unchanged: 1 },
    consequences: ['hides_forms', 'prevents_new_submissions', 'preserves_submissions_and_versions', 'does_not_recall_prior_deliveries'],
    cost: { kind: 'not_applicable' }, quota: [], effect: 'not_executed',
  }
}

export function trashResultFixture() {
  return {
    kind: 'form_lifecycle_result', version: 1, operation_type: 'forms.trash', operation_version: 1,
    variant: 'trash',
    items: [
      { workspace_id: 42, form_id: 81, previous_revision: 9, revision: 10, etag: '"form-81-v10"', outcome: 'trashed' },
      { workspace_id: 42, form_id: 82, previous_revision: 12, revision: 12, etag: '"form-82-v12"', outcome: 'already_trashed' },
    ],
    counts: { targets: 2, changes: 1, unchanged: 1 }, effect: 'committed',
  }
}

export function trashApprovalFixture() {
  return { ...approvalFixture(), ...TRASH_OPERATION, preview: trashPreviewFixture() }
}
