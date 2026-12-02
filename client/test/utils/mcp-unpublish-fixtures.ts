import { approvalFixture, OPERATION_ID } from './mcp-approval-fixtures'

export const UNPUBLISH_OPERATION = { operation_id: OPERATION_ID, operation_type: 'forms.visibility', operation_version: 1 }

export function unpublishPreviewFixture() {
  return {
    kind: 'form_lifecycle', version: 1, operation_type: 'forms.visibility', operation_version: 1,
    variant: 'draft',
    targets: [
      { workspace_id: 42, form_id: 81, expected_revision: 9, title: 'טופס ציבורי', visibility: 'public', transition: 'unpublish' },
      { workspace_id: 42, form_id: 82, expected_revision: 12, title: 'טופס שכבר בטיוטה', visibility: 'draft', transition: 'no_op' },
      { workspace_id: 42, form_id: 83, expected_revision: 6, title: 'טופס סגור', visibility: 'closed', transition: 'unpublish' },
    ],
    counts: { targets: 3, changes: 2, unchanged: 1 },
    consequences: [
      'public_form_and_edit_links_unavailable', 'preserves_submissions_versions_and_integrations',
      'does_not_cancel_issued_signing_requests', 'does_not_recall_prior_deliveries',
      'other_links_and_jobs_keep_existing_access_checks', 'normal_platform_safety_checks',
    ],
    cost: { kind: 'not_applicable' }, quota: [], effect: 'not_executed',
  }
}

export function unpublishResultFixture() {
  return {
    kind: 'form_lifecycle_result', version: 1, operation_type: 'forms.visibility', operation_version: 1,
    variant: 'draft', observation: 'recorded',
    items: [
      { workspace_id: 42, form_id: 81, previous_revision: 9, revision: 10, etag: '"form-81-v10"', outcome: 'unpublished' },
      { workspace_id: 42, form_id: 82, previous_revision: 12, revision: 12, etag: '"form-82-v12"', outcome: 'already_draft' },
      { workspace_id: 42, form_id: 83, previous_revision: 6, revision: 7, etag: '"form-83-v7"', outcome: 'unpublished' },
    ],
    counts: { targets: 3, changes: 2, unchanged: 1 }, effect: 'committed',
  }
}

export function unpublishApprovalFixture() {
  return { ...approvalFixture(), ...UNPUBLISH_OPERATION, preview: unpublishPreviewFixture() }
}
