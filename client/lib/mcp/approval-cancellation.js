import { parseTimestamp } from '../timestamps.js'
import { mcpError } from './errors.js'
import { assertShape as assert, closedRecord as record, boundedInteger as integer, matchesEntire, assertJsonBudget, freeze } from './closed-contract.js'

export const MCP_CANCELLATION_TARGETS = Object.freeze([
  'forms.fields.draft', 'forms.settings.draft', 'forms.calculations.draft', 'forms.logic.draft',
  'forms.trash', 'forms.visibility', 'submissions.export',
])
export const MCP_CANCELLATION_WARNINGS = Object.freeze([
  'work_continues_until_confirmation', 'in_flight_effects_may_complete',
  'accepted_effects_not_recalled', 'uncertain_effects_not_retried', 'no_rollback',
])
const KEYS = [
  'kind', 'version', 'operation_type', 'operation_version', 'target_operation_id',
  'target_operation_type', 'target_operation_version', 'source_proof_mode', 'observed_state',
  'pending_approval_included', 'planned_items', 'max_unstarted_items', 'expires_no_later_than', 'warnings',
]
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const TIMESTAMP = /^(?!0000)[0-9]{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12][0-9]|3[01])T(?:[01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]Z$/

export function isMcpCancellationUuid(value) {
  return matchesEntire(value, UUID)
}

export function readMcpCancellationPreview(value, operationType, operationVersion) {
  if (value?.kind !== 'operation_cancellation' || value.version !== 1
    || operationType !== 'operations.cancel' || operationVersion !== 1) throw mcpError('unsupported_preview')
  record(value, KEYS)
  assert(value.operation_type === operationType && value.operation_version === operationVersion
    && isMcpCancellationUuid(value.target_operation_id)
    && MCP_CANCELLATION_TARGETS.includes(value.target_operation_type) && value.target_operation_version === 1
    && ['pending', 'committed'].includes(value.source_proof_mode)
    && integer(value.planned_items, 0, 500) && integer(value.max_unstarted_items, 0, value.planned_items))
  const pending = value.source_proof_mode === 'pending'
  assert(value.pending_approval_included === pending
    && (pending
      ? value.observed_state === 'awaiting_approval' && value.max_unstarted_items === 0
      : ['queued', 'running'].includes(value.observed_state)))
  assert(matchesEntire(value.expires_no_later_than, TIMESTAMP)
    && parseTimestamp(value.expires_no_later_than, { allowLegacy: false }) !== null)
  assert(Array.isArray(value.warnings) && value.warnings.length === MCP_CANCELLATION_WARNINGS.length
    && value.warnings.every((warning, index) => warning === MCP_CANCELLATION_WARNINGS[index]))
  const preview = {
    kind: 'operation_cancellation', version: 1, operation_type: operationType, operation_version: operationVersion,
    target_operation_id: value.target_operation_id, target_operation_type: value.target_operation_type,
    target_operation_version: value.target_operation_version, source_proof_mode: value.source_proof_mode,
    observed_state: value.observed_state, pending_approval_included: value.pending_approval_included,
    planned_items: value.planned_items, max_unstarted_items: value.max_unstarted_items,
    expires_no_later_than: value.expires_no_later_than, warnings: [...value.warnings],
  }
  assertJsonBudget(preview)
  return freeze(preview)
}
