import { approvalFixture, operationReceiptFixture, OPERATION_ID } from './mcp-approval-fixtures'

export const CANCELLATION_TARGET_ID = '10000000-0000-4000-8000-000000000001'
export const CANCELLATION_OPERATION = { operation_id: OPERATION_ID, operation_type: 'operations.cancel', operation_version: 1 }

export function cancellationPreviewFixture() {
  return {
    kind: 'operation_cancellation', version: 1, operation_type: 'operations.cancel', operation_version: 1,
    target_operation_id: CANCELLATION_TARGET_ID, target_operation_type: 'submissions.export', target_operation_version: 1,
    source_proof_mode: 'committed', observed_state: 'queued', pending_approval_included: false,
    planned_items: 1, max_unstarted_items: 1, expires_no_later_than: '2030-01-02T03:04:05Z',
    warnings: [
      'work_continues_until_confirmation', 'in_flight_effects_may_complete',
      'accepted_effects_not_recalled', 'uncertain_effects_not_retried', 'no_rollback',
    ],
  }
}

export function cancellationResultFixture() {
  return {
    target_operation_id: CANCELLATION_TARGET_ID, outcome: 'cancellation_requested',
    pending_approval_cancelled: false, newly_cancelled_items: 1,
    target_receipt_at_commit: {
      operation_id: CANCELLATION_TARGET_ID, operation_type: 'submissions.export', operation_version: 1,
      state: 'cancelled', total: 1, completed: 0, failed: 0, accepted: 0, uncertain: 0,
      cancel_requested: true, artifact_ids: [],
      outcomes: [{ item_id: 1, state: 'cancelled', code: 'cancelled' }], outcomes_truncated: false,
    },
    rollback: 'not_performed',
  }
}

export function cancellationContractFixtures() {
  const queued = { preview: cancellationPreviewFixture(), result: cancellationResultFixture() }
  function pending(operation: string, planned: number) {
    const pair = structuredClone(queued)
    Object.assign(pair.preview, {
      target_operation_type: operation, source_proof_mode: 'pending', observed_state: 'awaiting_approval',
      pending_approval_included: true, planned_items: planned, max_unstarted_items: 0,
    })
    Object.assign(pair.result, { pending_approval_cancelled: true, newly_cancelled_items: 0 })
    Object.assign(pair.result.target_receipt_at_commit, { operation_type: operation, total: 0, outcomes: [] })
    return pair
  }
  const sending = structuredClone(queued)
  sending.preview.observed_state = 'running'
  sending.result.newly_cancelled_items = 0
  Object.assign(sending.result.target_receipt_at_commit, {
    state: 'running', outcomes: [{ item_id: 1, state: 'running', code: null }],
  })
  const already = structuredClone(queued)
  Object.assign(already.result, { outcome: 'already_requested', newly_cancelled_items: 0 })
  const completed = structuredClone(queued)
  Object.assign(completed.result, { outcome: 'no_unstarted_work', newly_cancelled_items: 0 })
  Object.assign(completed.result.target_receipt_at_commit, {
    state: 'succeeded', completed: 1, cancel_requested: false,
    outcomes: [{ item_id: 1, state: 'succeeded', code: null }],
  })
  return {
    queued_export_cancelled: queued,
    pending_native_approval_cancelled: pending('forms.trash', 0),
    pending_export_approval_cancelled: pending('submissions.export', 1),
    sending_export_no_recall: sending,
    already_requested_no_write: already,
    completed_during_approval_no_write: completed,
  }
}

export function cancellationApprovalFixture(horizonSeconds = 600) {
  const preview = cancellationPreviewFixture()
  preview.expires_no_later_than = new Date(Date.now() + horizonSeconds * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z')
  return { ...approvalFixture(), ...CANCELLATION_OPERATION, preview }
}

export function cancellationReceiptFixture(state = 'succeeded') {
  return { ...operationReceiptFixture(state), ...CANCELLATION_OPERATION }
}
