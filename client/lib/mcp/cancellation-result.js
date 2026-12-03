import { isMcpCancellationUuid, readMcpCancellationPreview } from './approval-cancellation.js'
import { readMcpOperationReceipt } from './approval-contracts.js'
import { assertShape as assert, closedRecord as record, boundedInteger as integer, assertJsonBudget, freeze } from './closed-contract.js'

export function readMcpCancellationResult(value, originalPreview) {
  const preview = readMcpCancellationPreview(originalPreview, 'operations.cancel', 1)
  record(value, [
    'target_operation_id', 'outcome', 'pending_approval_cancelled',
    'newly_cancelled_items', 'target_receipt_at_commit', 'rollback',
  ])
  assert(value.target_operation_id === preview.target_operation_id
    && ['cancellation_requested', 'already_requested', 'no_unstarted_work'].includes(value.outcome)
    && typeof value.pending_approval_cancelled === 'boolean'
    && integer(value.newly_cancelled_items, 0, preview.max_unstarted_items)
    && value.rollback === 'not_performed')
  const target = readMcpOperationReceipt(value.target_receipt_at_commit, {
    operation_id: preview.target_operation_id, operation_type: preview.target_operation_type,
    operation_version: preview.target_operation_version,
  })
  assert(target.artifact_ids.every(isMcpCancellationUuid))
  assert(target.cancel_requested === (value.outcome !== 'no_unstarted_work'))
  if (value.outcome !== 'cancellation_requested') {
    assert(value.pending_approval_cancelled === false && value.newly_cancelled_items === 0)
  }
  if (value.pending_approval_cancelled) {
    assert(preview.source_proof_mode === 'pending' && value.outcome === 'cancellation_requested'
      && target.state === 'cancelled' && target.total === 0)
  }
  const result = {
    target_operation_id: value.target_operation_id, outcome: value.outcome,
    pending_approval_cancelled: value.pending_approval_cancelled, newly_cancelled_items: value.newly_cancelled_items,
    target_receipt_at_commit: target, rollback: 'not_performed',
  }
  assertJsonBudget(result)
  return freeze(result)
}
