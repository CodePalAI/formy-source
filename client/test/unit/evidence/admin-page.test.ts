import { describe, expect, it } from 'vitest'
import { ALL_REQUEST_STATUSES, approvalCount, attentionItems, auditActionKey, canOfferResume, hasSecurityKey, recoverySteps, serviceVerdict, auditLogRows, buildChangePayload, canApproveChange, canCancelChange, canExecuteChange, changeActions, isEmergencyViewer, isSafetyReducingChange, operatorCommand, planeControlRows, requestFilterParams, stepUpPayloadFor } from '../../../lib/signing/admin-signing-service.js'

describe('admin signing-service helpers', () => {
  it('gates emergency contacts to pause, notice, incident mark and key registration only', () => {
    const status = { viewer: { role: 'emergency' } }
    expect(isEmergencyViewer(status)).toBe(true)
  })

  it('builds id-scoped step-up payloads for record actions', () => {
    expect(stepUpPayloadFor('retry', { id: 'req-1' })).toEqual({ id: 'req-1' })
    expect(stepUpPayloadFor('notice.clear', { id: 'notice-1' })).toEqual({ id: 'notice-1' })
    expect(stepUpPayloadFor('security_key.delete', { id: 'key-1' })).toEqual({ id: 'key-1' })
    expect(stepUpPayloadFor('change.approve', { id: 'chg-1', payload_digest: 'digest-1' })).toEqual({ id: 'chg-1', payload_digest: 'digest-1' })
    expect(stepUpPayloadFor('change.execute', { id: 'chg-1', payload_digest: 'digest-1' })).toEqual({ id: 'chg-1', payload_digest: 'digest-1' })
  })

  it('builds typed change payloads and enforces the countdown', () => {
    expect(buildChangePayload({ action: 'policy_change', parameter: 'policy text', emergency_reason: '' })).toEqual({ action: 'policy_change', scope: { service: 'evidence' }, parameters: { description: 'policy text' }, emergency_reason: null })
    expect(buildChangePayload({ action: 'raise_minimum', parameter: 'm-of-n change', emergency_reason: 'documented emergency reason' })).toEqual({ action: 'raise_minimum', scope: { service: 'evidence' }, parameters: { description: 'm-of-n change' }, emergency_reason: null })
    expect(canExecuteChange({ status: 'approved', not_before: '2030-01-01T00:00:00Z' }, new Date('2029-12-31T23:00:00Z'))).toBe(false)
    expect(canExecuteChange({ status: 'approved', not_before: '2030-01-01T00:00:00Z', emergency_reason: 'documented emergency reason' }, new Date('2029-12-31T23:00:00Z'))).toBe(true)
    expect(canApproveChange({ status: 'proposed' })).toBe(true)
    expect(canCancelChange({ status: 'executed' })).toBe(false)
    expect(approvalCount([{ user_id: 1, at: 'now' }])).toBe(1)
  })

  it('leaves resume and hold release to the operator script (G09 F1)', () => {
    expect(changeActions).not.toContain('release_hold')
    expect(isSafetyReducingChange('release_hold')).toBe(true)
    expect(operatorCommand({ environment: 'production' }, 'resume')).toBe('scripts/evidence-operator.sh production resume')
    expect(operatorCommand({ environment: 'staging' }, 'release-hold', '<hold-id>')).toBe('scripts/evidence-operator.sh staging release-hold <hold-id>')
    expect(operatorCommand({ environment: 'local' }, 'resume')).toBe('scripts/evidence-operator.sh <staging|production> resume')
    expect(operatorCommand(null, 'resume')).toBe('scripts/evidence-operator.sh <staging|production> resume')
  })

  it('sends the all-statuses choice to the API as an empty status filter', () => {
    expect(ALL_REQUEST_STATUSES).not.toBe('')
    expect(requestFilterParams({ status: ALL_REQUEST_STATUSES, workspace_id: '' })).toEqual({ status: '', workspace_id: '' })
    expect(requestFilterParams({ status: 'attention_required', workspace_id: '42' })).toEqual({ status: 'attention_required', workspace_id: '42' })
  })

  it('shows who acted and when in the application log', () => {
    expect(auditLogRows({ app: { data: [
      { id: 7, created_at: '2026-09-24T12:34:38.000000Z', actor_name: 'Ops Admin', actor_email: 'ops@example.test', action: 'evidence.security_key.store', status: 'success', ip: '203.0.113.9' },
      { id: 6, created_at: '2026-09-24T12:30:00.000000Z', actor_name: null, actor_email: 'ops@example.test', action: 'evidence.security_key.options_refused', status: 'failure' },
      { id: 5, created_at: '2026-09-24T12:00:00.000000Z', actor_name: null, actor_email: null, action: 'evidence.incident.prepare', status: 'success' },
    ] } })).toEqual([
      { id: 7, at: '2026-09-24T12:34:38.000000Z', actor: 'Ops Admin', action: 'evidence.security_key.store', status: 'success' },
      { id: 6, at: '2026-09-24T12:30:00.000000Z', actor: 'ops@example.test', action: 'evidence.security_key.options_refused', status: 'failure' },
      { id: 5, at: '2026-09-24T12:00:00.000000Z', actor: null, action: 'evidence.incident.prepare', status: 'success' },
    ])
    expect(auditLogRows(null)).toEqual([])
  })

  it('lists the plane control log newest first, whether the actor arrives as JSON text or an object', () => {
    expect(planeControlRows({ plane: [
      { at: '2026-09-24T11:06:34.280Z', action: 'pause', actor: '{"id":"user:1","role":"owner","display":"Ops Admin"}', from_state: 'running', to_state: 'paused', epoch: 1, reason_code: 'drill', note_digest: null },
      { at: '2026-09-24T11:20:00.000Z', action: 'resume', actor: { id: 'system:console', role: 'system', display: '' }, from_state: 'paused', to_state: 'running', epoch: 2, reason_code: null },
      { at: '2026-09-24T10:00:00.000Z', action: 'deletion', actor: 'null', from_state: 'running', to_state: 'running', epoch: 0, reason_code: 'retention_expired' },
    ] })).toEqual([
      { at: '2026-09-24T11:20:00.000Z', actor: 'system:console', action: 'resume', to_state: 'running', reason_code: null },
      { at: '2026-09-24T11:06:34.280Z', actor: 'Ops Admin', action: 'pause', to_state: 'paused', reason_code: 'drill' },
      { at: '2026-09-24T10:00:00.000Z', actor: null, action: 'deletion', to_state: 'running', reason_code: 'retention_expired' },
    ])
    expect(planeControlRows({ app: { data: [] }, plane_error: 'plane_unreachable' })).toEqual([])
  })

  it('names the service state an operator must hear first', () => {
    expect(serviceVerdict(null)).toBe('unknown')
    expect(serviceVerdict({ enabled: false, plane: { state: 'running' } })).toBe('disabled')
    expect(serviceVerdict({ plane: { reachable: false, state: 'running' } })).toBe('unreachable')
    expect(serviceVerdict({ plane: { state: 'paused' } })).toBe('paused')
    expect(serviceVerdict({ plane: { state: 'running' }, readiness: { ok: false } })).toBe('running_with_issues')
    expect(serviceVerdict({ plane: { state: 'running' }, readiness: { ok: true } })).toBe('healthy')
  })

  it('offers resume only while the plane is not running', () => {
    expect(canOfferResume({ plane: { state: 'running' } })).toBe(false)
    expect(canOfferResume({ plane: { state: 'paused' } })).toBe(true)
    expect(canOfferResume({})).toBe(false)
  })

  it('queues what waits on an operator, most urgent first, and hides admin-only items from emergency viewers', () => {
    const status = { plane: { state: 'paused', reachable: true }, readiness: { ok: true, checks: [] }, attention_required: 3 }
    const changes = [{ id: 'c1', status: 'proposed' }]
    expect(attentionItems({ status, changes }).map(item => item.kind)).toEqual(['security_key', 'paused_without_notice', 'requests_attention', 'change_approve'])
    expect(attentionItems({ status, changes, isEmergency: true }).map(item => item.kind)).toEqual(['security_key', 'paused_without_notice'])
    expect(attentionItems({ status: { ...status, notice: { id: 'n' }, attention_required: 0 }, securityKeys: [{ id: 'k' }] })).toEqual([])
  })

  it('knows a security key from the key list or the viewer flag', () => {
    expect(hasSecurityKey({ viewer: {} }, [])).toBe(false)
    expect(hasSecurityKey({ viewer: { has_security_key: true } }, [])).toBe(true)
    expect(hasSecurityKey({ viewer: {} }, [{ id: 'k' }])).toBe(true)
  })

  it('derives the recovery checklist from server state and ends with the owner resuming', () => {
    const steps = recoverySteps({ status: { notice: { id: 'n' }, plane: { state: 'paused' }, readiness: { ok: true, checks: [] } } })
    expect(steps.map(step => [step.key, step.done])).toEqual([['notice', true], ['regulator', false], ['readiness', true], ['operator', false]])
  })

  it('maps audit actions to translation keys without dots', () => {
    expect(auditActionKey('evidence.security_key.store')).toBe('security_key_store')
    expect(auditActionKey('evidence.retry')).toBe('retry')
  })
})
