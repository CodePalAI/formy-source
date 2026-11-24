import { describe, expect, it } from 'vitest'
import { MCP_JOB_STATES, readMcpOperationReceipt } from '~/lib/mcp/approval-contracts.js'
import { APPROVAL_ID, OPERATION, operationReceiptFixture } from '../utils/mcp-approval-fixtures'

describe('Closed durable operation receipt', () => {
  it.each(MCP_JOB_STATES)('preserves the exact canonical %s state without claiming execution from approval', state => {
    const receipt = operationReceiptFixture(state)
    if (state === 'partially_succeeded') Object.assign(receipt, { total: 2, completed: 1, cancel_requested: true })
    expect(readMcpOperationReceipt(receipt, OPERATION).state).toBe(state)
  })

  it('separates provider acceptance, completion, uncertainty and cancellation', () => {
    const value = {
      ...operationReceiptFixture('running'),
      total: 5, completed: 1, accepted: 1, failed: 0, uncertain: 1, cancel_requested: true,
      outcomes: [
        { item_id: 1, state: 'delivered', code: null },
        { item_id: 2, state: 'accepted', code: null },
        { item_id: 3, state: 'cancelled', code: 'cancelled' },
        { item_id: 4, state: 'uncertain', code: 'unknown_effect' },
        { item_id: 5, state: 'running', code: null },
      ],
    }
    expect(readMcpOperationReceipt(value, OPERATION)).toEqual(value)
    expect(Object.isFrozen(readMcpOperationReceipt(value, OPERATION).outcomes)).toBe(true)
  })

  it.each([
    { operation_id: APPROVAL_ID }, { operation_type: 'billing.change' }, { operation_version: 2 },
    { state: 'approved' }, { total: 501 }, { completed: -1 }, { completed: 0.5 },
    { total: 1, completed: 1, accepted: 1 }, { total: 1, completed: 1 },
    { total: 101 }, { outcomes_truncated: true }, { password: 'SENTINEL' },
    { artifact_ids: [APPROVAL_ID, APPROVAL_ID] }, { artifact_ids: ['https://evil.example'] },
  ])('rejects mismatched, malformed, contradictory or unbounded receipts: %j', change => {
    expect(() => readMcpOperationReceipt({ ...operationReceiptFixture(), ...change }, OPERATION)).toThrow('invalid_response')
  })

  it.each([
    { item_id: 2, state: 'queued', code: null },
    { item_id: 1, state: 'delivered', code: 'provider_failure' },
    { item_id: 1, state: 'uncertain', code: null },
    { item_id: 1, state: 'failed', code: null },
    { item_id: 1, state: 'running', code: 'SENTINEL' },
    { item_id: 1, state: 'approved', code: null },
    { item_id: 1, state: 'queued', code: null, recipient_id: 42 },
  ])('rejects unknown outcome shape or semantics: %j', outcome => {
    expect(() => readMcpOperationReceipt({
      ...operationReceiptFixture('running'), total: 1, outcomes: [outcome],
    }, OPERATION)).toThrow('invalid_response')
  })

  it('bounds outcome lists to 100 opaque positions, not recipient identities', () => {
    const outcomes = Array.from({ length: 100 }, (_, index) => ({ item_id: index + 1, state: 'queued', code: null }))
    const receipt = { ...operationReceiptFixture(), total: 500, outcomes, outcomes_truncated: true }
    expect(readMcpOperationReceipt(receipt, OPERATION).outcomes).toHaveLength(100)
    expect(() => readMcpOperationReceipt({
      ...receipt, outcomes: [...outcomes, { item_id: 101, state: 'queued', code: null }],
    }, OPERATION)).toThrow('invalid_response')
  })

  it('never treats a pending or denied receipt as recorded approval', () => {
    expect(() => readMcpOperationReceipt(operationReceiptFixture('awaiting_approval'), OPERATION, 'approve')).toThrow('invalid_response')
    expect(() => readMcpOperationReceipt(operationReceiptFixture('denied'), OPERATION, 'approve')).toThrow('invalid_response')
    expect(() => readMcpOperationReceipt(operationReceiptFixture('succeeded'), OPERATION, 'deny')).toThrow('invalid_response')
    expect(readMcpOperationReceipt(operationReceiptFixture('denied'), OPERATION, 'deny').state).toBe('denied')
  })
})
