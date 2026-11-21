import { describe, expect, it } from 'vitest'
import { readMcpApproval } from '~/lib/mcp/approval-contracts.js'
import { readMcpApprovalPreview } from '~/lib/mcp/approval-previews.js'
import { APPROVAL_DECISION, APPROVAL_ID, OPERATION_ID, approvalFixture } from '../utils/mcp-approval-fixtures'

const context = { approvalId: APPROVAL_ID, actorId: 7 }

describe('Exact session actor and closed bind envelope', () => {
  it('returns an immutable closed projection without decision proof or raw adapter data', () => {
    const response = approvalFixture()
    const safe = readMcpApproval(response, context)
    expect(safe.actor.id).toBe(context.actorId)
    expect(safe.client.metadata_trusted).toBe(false)
    expect(Object.isFrozen(safe.preview.changes[0].facts)).toBe(true)
    expect(safe).not.toHaveProperty('decision_token')
    expect(JSON.stringify(safe)).not.toContain(APPROVAL_DECISION)
    expect(safe.preview).not.toBe(response.preview)
  })

  it.each([
    { approval_id: OPERATION_ID }, { operation_id: 'untrusted' }, { operation_version: 0 },
    { operation_type: '<img src=x>' }, { operation_type: ['forms.publish'] },
    { proposal_hash: ['a'.repeat(64)] }, { decision_token: [APPROVAL_DECISION] }, { decision_token: 'short' },
    { expires_at: '2026-02-30T12:00:00Z' }, { decision_expires_at: '2100-01-01T00:00:00Z' },
    { decision_expires_at: 'tomorrow' }, { effect: 'executed' },
    { actor: { id: 8, name: 'Different actor' } }, { actor: { id: '7', name: 'Not a canonical integer' } },
    { actor: { id: 7, name: 'Owner', email: 'SENTINEL_PRIVATE_EMAIL' } },
    { client: { id: OPERATION_ID, name: 'Unreviewed', metadata_trusted: true } },
    { client: { id: OPERATION_ID, name: 'Unreviewed', metadata_trusted: false, icon: 'https://evil.example' } },
    { verification: { password_required: false, two_factor_required: false, passwordless_supported: false } },
    { verification: { password_required: true, two_factor_required: false, passwordless_supported: true } },
    { verification: { password_required: true, two_factor_required: 'false', passwordless_supported: false } },
    { unexpected: 'SENTINEL' },
  ])('rejects malformed, substituted, expanded or unsupported bind metadata: %j', change => {
    expect(() => readMcpApproval({ ...approvalFixture(), ...change }, context)).toThrow('invalid_response')
  })

  it('does not silently accept the old envelope without actor and client proof', () => {
    const value = approvalFixture()
    delete value.actor
    delete value.client
    expect(() => readMcpApproval(value, context)).toThrow('invalid_response')
  })

  it.each([
    {}, null, [], { recipient_ids: [11, 12], destination: 'synthetic test-only adapter' },
    { kind: 'future', schema_version: 1 }, { kind: 'authoring', schema_version: 99 },
  ])('fails closed rather than generically rendering unknown previews: %j', preview => {
    expect(() => readMcpApprovalPreview(preview, 'forms.publish', 1)).toThrow('unsupported_preview')
  })
})
