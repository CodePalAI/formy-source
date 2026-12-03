import { describe, expect, it } from 'vitest'
import { readMcpApprovalPreview } from '~/lib/mcp/approval-previews.js'
import { MCP_CANCELLATION_TARGETS, MCP_CANCELLATION_WARNINGS, readMcpCancellationPreview } from '~/lib/mcp/approval-cancellation.js'
import { readMcpCancellationResult } from '~/lib/mcp/cancellation-result.js'
import { readMcpApproval, readMcpOperationReceipt } from '~/lib/mcp/approval-contracts.js'
import { APPROVAL_ID, OPERATION, operationReceiptFixture } from '../utils/mcp-approval-fixtures'
import {
  CANCELLATION_OPERATION, CANCELLATION_TARGET_ID, cancellationApprovalFixture, cancellationContractFixtures,
  cancellationPreviewFixture, cancellationReceiptFixture, cancellationResultFixture,
} from '../utils/mcp-cancellation-fixtures'

const parse = value => readMcpApprovalPreview(value, 'operations.cancel', 1)
const cases = Object.entries(cancellationContractFixtures())

describe('Closed cancellation preview v1, not runtime qualification', () => {
  it.each(cases)('preserves the exact fourteen-key %s contract fixture', (_name, pair) => {
    const preview = parse(pair.preview)
    expect(Object.keys(preview)).toHaveLength(14)
    expect(preview).toEqual(pair.preview)
    expect(preview).not.toBe(pair.preview)
    expect(preview.warnings).not.toBe(pair.preview.warnings)
    expect(Object.isFrozen(preview)).toBe(true)
    expect(Object.isFrozen(preview.warnings)).toBe(true)
  })

  it.each(MCP_CANCELLATION_TARGETS)('accepts only declared target discriminator %s without asserting its readiness', operation => {
    const preview = { ...cancellationPreviewFixture(), target_operation_type: operation }
    expect(parse(preview).target_operation_type).toBe(operation)
  })

  it('keeps the pending native fixture on trash, not a fabricated pending Direct authoring operation', () => {
    const pair = cancellationContractFixtures().pending_native_approval_cancelled
    expect(pair.preview.target_operation_type).toBe('forms.trash')
    expect(parse(pair.preview)).toMatchObject({
      source_proof_mode: 'pending', observed_state: 'awaiting_approval',
      pending_approval_included: true, planned_items: 0, max_unstarted_items: 0,
    })
  })

  it('distinguishes a pending export intention from persisted effects', () => {
    const pair = cancellationContractFixtures().pending_export_approval_cancelled
    expect(parse(pair.preview)).toMatchObject({ planned_items: 1, max_unstarted_items: 0 })
    expect(readMcpCancellationResult(pair.result, pair.preview).target_receipt_at_commit.total).toBe(0)
  })

  it.each([
    { operation_type: 'operations.result' }, { operation_version: 2 },
    { target_operation_id: '10000000-0000-0000-8000-000000000001' },
    { target_operation_id: '10000000-0000-4000-7000-000000000001' },
    { target_operation_id: 'A0000000-0000-4000-8000-000000000001' },
    { target_operation_id: `${CANCELLATION_TARGET_ID}\n` }, { target_operation_id: null },
    { target_operation_type: 'operations.cancel' }, { target_operation_type: 'operations.status' },
    { target_operation_type: 'submissions.send' }, { target_operation_version: 2 }, { target_operation_version: '1' },
    { source_proof_mode: 'worker' }, { source_proof_mode: null }, { source_proof_mode: 'pending' },
    { observed_state: 'awaiting_approval' }, { observed_state: 'succeeded' }, { observed_state: 'sending' },
    { pending_approval_included: true }, { pending_approval_included: 'false' },
    { planned_items: -1 }, { planned_items: 0 }, { planned_items: 501 }, { planned_items: 1.5 },
    { planned_items: Number.MAX_SAFE_INTEGER + 1 }, { planned_items: NaN }, { planned_items: Infinity },
    { planned_items: '1' }, { max_unstarted_items: -1 }, { max_unstarted_items: 2 },
    { max_unstarted_items: '1' }, { max_unstarted_items: 1.5 },
    { expires_no_later_than: '2030-02-29T03:04:05Z' },
    { expires_no_later_than: '2030-01-02T03:04:05.000Z' },
    { expires_no_later_than: '2030-01-02T03:04:05+00:00' },
    { expires_no_later_than: '2030-01-02T03:04:05Z\n' },
    { expires_no_later_than: '0000-01-02T03:04:05Z' },
    { expires_no_later_than: '2030-01-02T24:00:00Z' }, { expires_no_later_than: null },
    { warnings: [] }, { warnings: ['no_rollback'] }, { warnings: null },
    { warnings: [...MCP_CANCELLATION_WARNINGS, 'recalls_deliveries'] },
    { warnings: [...MCP_CANCELLATION_WARNINGS].reverse() },
    { cost: { kind: 'not_applicable' } }, { quota: [] }, { effect: 'not_executed' },
    { title: 'Invented source title' }, { target_current_state: 'cancelled' },
    { authority: {} }, { result: cancellationResultFixture() },
  ])('rejects altered closed shape or frozen binding: %j', patch => {
    expect(() => parse({ ...cancellationPreviewFixture(), ...patch })).toThrow('invalid_response')
  })

  it.each([0, 500])('retains the exact %s effect bound without truncating or promising that work stops', total => {
    const preview = { ...cancellationPreviewFixture(), planned_items: total, max_unstarted_items: total }
    expect(parse(preview)).toEqual(preview)
  })

  it.each([
    { observed_state: 'queued' }, { observed_state: 'running' },
    { max_unstarted_items: 1 }, { pending_approval_included: false },
  ])('rejects a pending preview which contradicts its proof mode: %j', patch => {
    const preview = cancellationContractFixtures().pending_export_approval_cancelled.preview
    expect(() => parse({ ...preview, ...patch })).toThrow('invalid_response')
  })

  it('requires every key, exact object shape and each warning exactly once in its declared order', () => {
    for (const key of Object.keys(cancellationPreviewFixture())) {
      const preview = cancellationPreviewFixture()
      Reflect.deleteProperty(preview, key)
      expect(() => parse(preview)).toThrow()
    }
    for (const value of [null, [], 'operation_cancellation', 1]) expect(() => parse(value)).toThrow()
    for (let index = 0; index < MCP_CANCELLATION_WARNINGS.length; index += 1) {
      const preview = cancellationPreviewFixture()
      preview.warnings[index] = preview.warnings[(index + 1) % preview.warnings.length]
      expect(() => parse(preview)).toThrow('invalid_response')
    }
  })

  it.each([
    { kind: 'operation_cancellation_result' }, { kind: 'json' }, { kind: 'html' }, { kind: 'unknown' },
    { version: 2 }, { version: '1' },
  ])('preserves unknown-kind and version rejection: %j', patch => {
    expect(() => parse({ ...cancellationPreviewFixture(), ...patch })).toThrow('unsupported_preview')
  })

  it('does not admit cancellation under another outer operation or version', () => {
    expect(() => readMcpCancellationPreview(cancellationPreviewFixture(), 'forms.trash', 1)).toThrow('unsupported_preview')
    expect(() => readMcpCancellationPreview(cancellationPreviewFixture(), 'operations.cancel', 2)).toThrow('unsupported_preview')
    expect(() => readMcpApprovalPreview(cancellationPreviewFixture(), undefined, undefined)).toThrow('unsupported_preview')
  })

  it('binds a separate command identity, actor and current password/MFA without exposing decision proof', () => {
    const response = cancellationApprovalFixture()
    const approval = readMcpApproval(response, { approvalId: APPROVAL_ID, actorId: 7 })
    expect(approval.operation_id).toBe(CANCELLATION_OPERATION.operation_id)
    expect(approval.preview.target_operation_id).toBe(CANCELLATION_TARGET_ID)
    expect(approval).not.toHaveProperty('decision_token')
    expect(approval.verification).toEqual({ password_required: true, two_factor_required: false, passwordless_supported: false })
    expect(() => readMcpApproval(response, { approvalId: APPROVAL_ID, actorId: 8 })).toThrow('invalid_response')
    response.operation_id = CANCELLATION_TARGET_ID
    expect(() => readMcpApproval(response, { approvalId: APPROVAL_ID, actorId: 7 })).toThrow('invalid_response')
  })
})

describe('Original-preview-bound cancellation result, not current target state', () => {
  it.each(cases)('detaches exactly six result and thirteen target receipt keys for %s', (_name, pair) => {
    const result = readMcpCancellationResult(pair.result, pair.preview)
    expect(result).toEqual(pair.result)
    expect(Object.keys(result)).toHaveLength(6)
    expect(Object.keys(result.target_receipt_at_commit)).toHaveLength(13)
    expect(result.target_receipt_at_commit).not.toBe(pair.result.target_receipt_at_commit)
    expect(result.target_receipt_at_commit.outcomes).not.toBe(pair.result.target_receipt_at_commit.outcomes)
    expect(Object.isFrozen(result.target_receipt_at_commit.artifact_ids)).toBe(true)
    expect(Object.isFrozen(result.target_receipt_at_commit.outcomes)).toBe(true)
    expect(Object.isFrozen(result)).toBe(true)
  })

  it('retains a running target after a committed cancellation request without a recall claim', () => {
    const pair = cancellationContractFixtures().sending_export_no_recall
    expect(readMcpCancellationResult(pair.result, pair.preview)).toMatchObject({
      outcome: 'cancellation_requested', newly_cancelled_items: 0, rollback: 'not_performed',
      target_receipt_at_commit: { state: 'running', cancel_requested: true },
    })
  })

  it('keeps a source-authorized historical snapshot unchanged after the preview horizon', () => {
    const preview = { ...cancellationPreviewFixture(), expires_no_later_than: '2020-01-01T00:00:00Z' }
    expect(readMcpCancellationResult(cancellationResultFixture(), preview)).toEqual(cancellationResultFixture())
  })

  it.each([
    { target_operation_id: '30000000-0000-4000-8000-000000000003' },
    { outcome: 'cancelled' }, { outcome: 'rolled_back' }, { outcome: null },
    { pending_approval_cancelled: true }, { pending_approval_cancelled: 'false' },
    { newly_cancelled_items: -1 }, { newly_cancelled_items: 2 }, { newly_cancelled_items: '1' },
    { newly_cancelled_items: 1.5 }, { newly_cancelled_items: 501 },
    { rollback: 'performed' }, { rollback: false },
    { kind: 'operation_cancellation_result' }, { version: 1 }, { observation: 'recorded' },
    { effect: 'committed' }, { receipt: cancellationReceiptFixture() }, { current_state: 'cancelled' },
    { target_receipt_at_commit: null }, { target_receipt_at_commit: [] },
    { url: 'https://example.test/result' },
  ])('rejects unsupported or unbound result claims: %j', patch => {
    expect(() => readMcpCancellationResult({ ...cancellationResultFixture(), ...patch }, cancellationPreviewFixture())).toThrow('invalid_response')
  })

  it.each([
    { operation_id: CANCELLATION_OPERATION.operation_id }, { operation_type: 'forms.trash' }, { operation_version: 2 },
    { state: 'unknown' }, { total: 501 }, { total: '1' }, { completed: 2 },
    { completed: 1, failed: 1 }, { cancel_requested: false }, { artifact_ids: ['malformed'] },
    { artifact_ids: ['A0000000-0000-4000-8000-000000000001'] },
    { outcomes: [{ item_id: 2, state: 'cancelled', code: 'cancelled' }] },
    { outcomes: [{ item_id: 1, state: 'running', code: 'cancelled' }] },
    { outcomes: [{ item_id: 1, state: 'uncertain', code: null }] },
    { outcomes: [{ item_id: 1, state: 'cancelled', code: 'cancelled', recipient: 'private' }] },
    { outcomes_truncated: true }, { observation: 'current' }, { result: {} },
  ])('retains the common receipt rules within the exact target binding: %j', patch => {
    const result = cancellationResultFixture()
    Object.assign(result.target_receipt_at_commit, patch)
    expect(() => readMcpCancellationResult(result, cancellationPreviewFixture())).toThrow('invalid_response')
  })

  it('requires all result, nested receipt and outcome keys without implicit defaults', () => {
    for (const path of [[], ['target_receipt_at_commit'], ['target_receipt_at_commit', 'outcomes', 0]]) {
      const original = cancellationResultFixture()
      const record = path.reduce((value, key) => value[key], original)
      for (const key of Object.keys(record)) {
        const result = cancellationResultFixture()
        Reflect.deleteProperty(path.reduce((value, part) => value[part], result), key)
        expect(() => readMcpCancellationResult(result, cancellationPreviewFixture())).toThrow('invalid_response')
      }
    }
  })

  it.each(['already_requested', 'no_unstarted_work'])('requires truthful zero new changes for %s', outcome => {
    const result = cancellationResultFixture()
    result.outcome = outcome
    result.target_receipt_at_commit.cancel_requested = outcome === 'already_requested'
    expect(() => readMcpCancellationResult(result, cancellationPreviewFixture())).toThrow('invalid_response')
    result.newly_cancelled_items = 0
    expect(readMcpCancellationResult(result, cancellationPreviewFixture()).outcome).toBe(outcome)
    result.pending_approval_cancelled = true
    expect(() => readMcpCancellationResult(result, cancellationPreviewFixture())).toThrow('invalid_response')
    result.pending_approval_cancelled = false
    result.target_receipt_at_commit.cancel_requested = !result.target_receipt_at_commit.cancel_requested
    expect(() => readMcpCancellationResult(result, cancellationPreviewFixture())).toThrow('invalid_response')
  })

  it('requires a genuinely pending, cancelled, zero-effect recorded approval when its transition is claimed', () => {
    const pair = cancellationContractFixtures().pending_export_approval_cancelled
    pair.result.target_receipt_at_commit.state = 'running'
    expect(() => readMcpCancellationResult(pair.result, pair.preview)).toThrow('invalid_response')
    pair.result.target_receipt_at_commit.state = 'cancelled'
    pair.result.target_receipt_at_commit.total = 1
    expect(() => readMcpCancellationResult(pair.result, pair.preview)).toThrow('invalid_response')
  })

  it('preserves bounded target artifact IDs and large counters independently of the zero-effect command', () => {
    const preview = { ...cancellationPreviewFixture(), planned_items: 500, max_unstarted_items: 500 }
    const result = cancellationResultFixture()
    result.newly_cancelled_items = 500
    Object.assign(result.target_receipt_at_commit, {
      total: 500, artifact_ids: ['30000000-0000-4000-8000-000000000003'],
      outcomes: Array.from({ length: 100 }, (_, index) => ({ item_id: index + 1, state: 'cancelled', code: 'cancelled' })),
      outcomes_truncated: true,
    })
    const read = readMcpCancellationResult(result, preview)
    expect(read).toEqual(result)
    expect(read.target_receipt_at_commit.artifact_ids).not.toBe(result.target_receipt_at_commit.artifact_ids)
    result.target_receipt_at_commit.outcomes.push({ item_id: 101, state: 'cancelled', code: 'cancelled' })
    expect(() => readMcpCancellationResult(result, preview)).toThrow('invalid_response')
  })

  it('does not turn an absent result or receipt into a domain outcome', () => {
    for (const value of [null, {}, [], cancellationReceiptFixture()]) {
      expect(() => readMcpCancellationResult(value, cancellationPreviewFixture())).toThrow()
    }
    expect(() => readMcpCancellationResult(cancellationResultFixture(), undefined)).toThrow('unsupported_preview')
  })
})

describe('Cancellation command receipt is not its target receipt', () => {
  it.each(['succeeded', 'denied', 'expired', 'stale'])('keeps zero own effects for %s', state => {
    expect(readMcpOperationReceipt(cancellationReceiptFixture(state), CANCELLATION_OPERATION)).toEqual(cancellationReceiptFixture(state))
  })

  it.each([
    { total: 1, completed: 1 }, { total: 1, outcomes: [{ item_id: 1, state: 'cancelled', code: 'cancelled' }] },
    { artifact_ids: [CANCELLATION_TARGET_ID] }, { outcomes_truncated: true },
    { result: cancellationResultFixture() }, { target_operation_id: CANCELLATION_TARGET_ID },
  ])('rejects target effects or domain payload inserted into the own-command response: %j', patch => {
    expect(() => readMcpOperationReceipt({ ...cancellationReceiptFixture(), ...patch }, CANCELLATION_OPERATION)).toThrow('invalid_response')
  })

  it('does not apply the cancellation-only zero-effect rule to other operation receipts', () => {
    const receipt = { ...operationReceiptFixture('succeeded'), total: 1, completed: 1 }
    expect(readMcpOperationReceipt(receipt, OPERATION)).toEqual(receipt)
    const target = cancellationResultFixture().target_receipt_at_commit
    expect(() => readMcpOperationReceipt(target, CANCELLATION_OPERATION)).toThrow('invalid_response')
  })
})
