import { isMcpUuid } from './privacy.js'
import { readMcpApprovalPreview } from './approval-previews.js'
import { isMcpCancellationUuid } from './approval-cancellation.js'
import { assertShape as assert, closedRecord as record, boundedInteger as integer, boundedText, uniqueList, freeze, matchesEntire } from './closed-contract.js'

export const MCP_JOB_STATES = [
  'awaiting_approval', 'queued', 'running', 'accepted', 'delivered', 'succeeded',
  'partially_succeeded', 'failed', 'cancelled', 'uncertain', 'expired', 'denied', 'revoked', 'stale',
]
const OUTCOME_STATES = new Set(['queued', 'running', 'accepted', 'delivered', 'succeeded', 'failed', 'cancelled', 'uncertain'])
const OUTCOME_CODES = new Set([
  'not_found', 'not_authorized', 'conflict', 'limit_exceeded', 'provider_failure',
  'cancelled', 'unknown_effect', 'not_configured', 'expired', 'revoked',
])
const COUNTERS = ['completed', 'failed', 'accepted', 'uncertain']
const PROOF = /^[a-f0-9]{64}$/

export function isMcpVerificationCode(value) {
  return matchesEntire(value, /^(?:[0-9]{6}|[A-Za-z0-9]{8})$/)
}

export function readMcpApproval(value, { approvalId, actorId }) {
  record(value, [
    'approval_id', 'operation_id', 'operation_type', 'operation_version', 'proposal_hash',
    'expires_at', 'decision_expires_at', 'decision_token', 'preview', 'verification', 'effect', 'actor', 'client',
  ])
  assert(isMcpUuid(approvalId) && value.approval_id === approvalId && isMcpUuid(value.operation_id))
  assert(typeof value.operation_type === 'string' && value.operation_type.length <= 100
    && matchesEntire(value.operation_type, /^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+$/) && integer(value.operation_version, 1))
  assert(matchesEntire(value.proposal_hash, PROOF) && matchesEntire(value.decision_token, PROOF) && value.effect === 'not_executed')
  const timestamp = value => typeof value === 'string'
    && matchesEntire(value, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/) && Number.isFinite(Date.parse(value))
    && new Date(value).toISOString().slice(0, 19) === value.slice(0, 19)
  assert(timestamp(value.expires_at) && timestamp(value.decision_expires_at)
    && Date.parse(value.decision_expires_at) <= Date.parse(value.expires_at))
  record(value.verification, ['password_required', 'two_factor_required', 'passwordless_supported'])
  assert(value.verification.password_required === true && typeof value.verification.two_factor_required === 'boolean'
    && value.verification.passwordless_supported === false)
  record(value.actor, ['id', 'name'])
  record(value.client, ['id', 'name', 'metadata_trusted'])
  assert(integer(value.actor.id, 1) && value.actor.id === actorId)
  assert(isMcpUuid(value.client.id) && value.client.metadata_trusted === false)
  boundedText(value.actor.name, 255)
  boundedText(value.client.name, 255)
  const preview = readMcpApprovalPreview(value.preview, value.operation_type, value.operation_version)
  if (preview.kind === 'operation_cancellation') {
    assert(isMcpCancellationUuid(value.operation_id) && value.operation_id !== preview.target_operation_id)
  }
  return freeze({
    approval_id: value.approval_id, operation_id: value.operation_id, operation_type: value.operation_type,
    operation_version: value.operation_version, proposal_hash: value.proposal_hash,
    expires_at: value.expires_at, decision_expires_at: value.decision_expires_at,
    preview, actor: { ...value.actor }, client: { ...value.client },
    verification: { ...value.verification }, effect: 'not_executed',
  })
}

export function readMcpOperationReceipt(value, bound, decision = null) {
  record(value, [
    'operation_id', 'operation_type', 'operation_version', 'state', 'total',
    ...COUNTERS, 'cancel_requested', 'artifact_ids', 'outcomes', 'outcomes_truncated',
  ])
  assert(isMcpUuid(value.operation_id) && value.operation_id === bound.operation_id
    && value.operation_type === bound.operation_type && value.operation_version === bound.operation_version)
  assert(integer(value.operation_version, 1) && MCP_JOB_STATES.includes(value.state))
  assert(integer(value.total, 0, 500) && COUNTERS.every(key => integer(value[key], 0, value.total)))
  assert(COUNTERS.reduce((sum, key) => sum + value[key], 0) <= value.total)
  assert(typeof value.cancel_requested === 'boolean' && typeof value.outcomes_truncated === 'boolean')
  assert(decision !== 'deny' || value.state === 'denied')
  assert(decision !== 'approve' || !['awaiting_approval', 'denied'].includes(value.state))
  const artifactIds = uniqueList(value.artifact_ids, 20, isMcpUuid)
  if (value.operation_type === 'operations.cancel') {
    assert(value.operation_version === 1 && isMcpCancellationUuid(value.operation_id)
      && value.total === 0 && artifactIds.length === 0)
  }
  if (value.state === 'succeeded') {
    assert(value.completed === value.total && value.failed === 0 && value.accepted === 0 && value.uncertain === 0)
  }
  if (value.state === 'partially_succeeded') {
    assert(value.completed > 0 && value.completed < value.total && (value.failed > 0 || value.cancel_requested)
      && value.accepted === 0 && value.uncertain === 0)
  }
  if (['awaiting_approval', 'queued', 'denied', 'stale'].includes(value.state)) {
    assert(COUNTERS.every(key => value[key] === 0) && artifactIds.length === 0)
  }
  assert(Array.isArray(value.outcomes) && value.outcomes.length <= Math.min(value.total, 100))
  assert(value.outcomes_truncated === (value.total > 100))
  const ids = new Set()
  const counts = { completed: 0, failed: 0, accepted: 0, uncertain: 0 }
  const outcomes = value.outcomes.map(outcome => {
    record(outcome, ['item_id', 'state', 'code'])
    assert(integer(outcome.item_id, 1, value.total) && !ids.has(outcome.item_id) && OUTCOME_STATES.has(outcome.state))
    ids.add(outcome.item_id)
    assert(outcome.code === null || OUTCOME_CODES.has(outcome.code))
    if (['queued', 'running', 'accepted', 'delivered', 'succeeded'].includes(outcome.state)) assert(outcome.code === null)
    if (outcome.state === 'failed') assert(outcome.code !== null)
    if (outcome.state === 'uncertain') assert(outcome.code === 'unknown_effect')
    const counter = ['delivered', 'succeeded'].includes(outcome.state) ? 'completed' : outcome.state
    if (Object.hasOwn(counts, counter)) counts[counter] += 1
    return { item_id: outcome.item_id, state: outcome.state, code: outcome.code }
  })
  assert(COUNTERS.every(key => counts[key] <= value[key]))
  return freeze({
    operation_id: value.operation_id, operation_type: value.operation_type, operation_version: value.operation_version,
    state: value.state, total: value.total, completed: value.completed, failed: value.failed,
    accepted: value.accepted, uncertain: value.uncertain, cancel_requested: value.cancel_requested,
    artifact_ids: artifactIds, outcomes, outcomes_truncated: value.outcomes_truncated,
  })
}
