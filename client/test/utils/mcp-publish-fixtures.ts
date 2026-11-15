import { approvalFixture, OPERATION_ID } from './mcp-approval-fixtures'

export const PUBLISH_OPERATION = { operation_id: OPERATION_ID, operation_type: 'forms.visibility', operation_version: 1 }

export function publishPreviewFixture() {
  return {
    kind: 'form_lifecycle', version: 1, operation_type: 'forms.visibility', operation_version: 1,
    variant: 'publish',
    targets: [
      { workspace_id: 42, form_id: 81, expected_revision: 9, title: 'טופס בטיוטה', visibility: 'draft', transition: 'publish' },
      { workspace_id: 42, form_id: 82, expected_revision: 12, title: 'טופס שכבר מפורסם', visibility: 'public', transition: 'no_op' },
      { workspace_id: 42, form_id: 83, expected_revision: 6, title: 'טופס סגור', visibility: 'closed', transition: 'publish' },
    ],
    counts: { targets: 3, changes: 2, unchanged: 1 },
    consequences: [
      'public_form_and_links_available', 'responses_run_integrations_and_notifications',
      'counts_toward_active_form_limit', 'requires_verified_email',
      'first_publication_follows_native_publishing', 'normal_platform_safety_checks',
    ],
    cost: { kind: 'not_applicable' }, quota: [], effect: 'not_executed',
  }
}

export function publishResultFixture() {
  return {
    kind: 'form_lifecycle_result', version: 1, operation_type: 'forms.visibility', operation_version: 1,
    variant: 'publish', observation: 'recorded',
    items: [
      { workspace_id: 42, form_id: 81, previous_revision: 9, revision: 10, etag: '"form-81-v10"', outcome: 'published' },
      { workspace_id: 42, form_id: 82, previous_revision: 12, revision: 12, etag: '"form-82-v12"', outcome: 'already_public' },
      { workspace_id: 42, form_id: 83, previous_revision: 6, revision: 7, etag: '"form-83-v7"', outcome: 'published' },
    ],
    counts: { targets: 3, changes: 2, unchanged: 1 }, effect: 'committed',
  }
}

export function publishApprovalFixture() {
  return { ...approvalFixture(), ...PUBLISH_OPERATION, preview: publishPreviewFixture() }
}
