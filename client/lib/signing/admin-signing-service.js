// Releasing a hold is not offered: only the owner's operator session can do it
// (G09 F1). release_hold stays reducing so proposals made before then still read right.
export const changeActions = ['retention_shortening', 'minimum_lowering', 'key_change', 'trust_change', 'algorithm_change', 'policy_change', 'raise_minimum']
export const reducingChangeActions = new Set(['release_hold', 'retention_shortening', 'minimum_lowering', 'key_change', 'trust_change', 'algorithm_change', 'policy_change'])
export const OPERATOR_SCRIPT = 'scripts/evidence-operator.sh'
// Select items cannot use an empty-string value, so "all" stands in for the
// API's empty status filter.
export const ALL_REQUEST_STATUSES = 'all'
export function requestFilterParams(filters) {
  return { ...filters, status: filters.status === ALL_REQUEST_STATUSES ? '' : filters.status }
}
export function auditLogRows(audit) {
  return (audit?.app?.data || []).map(entry => ({
    id: entry.id,
    at: entry.created_at ?? null,
    actor: entry.actor_name || entry.actor_email || null,
    action: entry.action ?? null,
    status: entry.status ?? null,
  }))
}
export function planeControlRows(audit) {
  const entries = Array.isArray(audit?.plane) ? audit.plane : []
  return entries
    .map(entry => ({
      at: entry.at ?? null,
      actor: actorDisplay(entry.actor),
      action: entry.action ?? null,
      to_state: entry.to_state ?? null,
      reason_code: entry.reason_code ?? null,
    }))
    .sort((a, b) => String(b.at ?? '').localeCompare(String(a.at ?? '')))
}
// The plane stores the actor as JSON text; the application's fake plane keeps it as an object.
function actorDisplay(actor) {
  let value = actor
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value)
    } catch {
      return value || null
    }
  }
  if (!value || typeof value !== 'object') return null
  return value.display || value.id || null
}
export function isEmergencyViewer(status) {
  return status?.viewer?.role === 'emergency'
}
export function stepUpPayloadFor(action, row = {}) {
  if (['retry', 'notice.clear', 'security_key.delete'].includes(action)) return { id: row.id }
  if (['change.approve', 'change.execute'].includes(action)) return { id: row.id, payload_digest: row.payload_digest }
  return { ...row }
}
export function isSafetyReducingChange(action) {
  return reducingChangeActions.has(action)
}
export function buildChangePayload(form) {
  const payload = { action: form.action, scope: { service: 'evidence' }, parameters: form.parameter ? { description: form.parameter } : {} }
  return { ...payload, emergency_reason: form.action === 'raise_minimum' ? null : (form.emergency_reason || null) }
}
export function hasEnoughDescription(value) {
  return String(value || '').trim().length >= 10
}
export function hasEnoughReason(value) {
  return String(value || '').trim().length >= 20
}
export function approvalCount(approvals) {
  return Array.isArray(approvals) ? approvals.length : (approvals || 0)
}
export function canApproveChange(row) {
  return row?.status === 'proposed'
}
export function canExecuteChange(row, now = new Date()) {
  if (row?.status && row.status !== 'approved') return false
  if (row?.emergency_reason) return true
  if (!row?.not_before) return true
  return new Date(row.not_before).getTime() <= now.getTime()
}
export function canCancelChange(row) {
  return ['proposed', 'approved'].includes(row?.status)
}
// The status endpoint reports plane_running as failing while paused, which is
// the very condition resume fixes.
export function readyForResume(status) {
  const checks = status?.readiness?.checks
  if (!Array.isArray(checks) || checks.length === 0) return Boolean(status?.readiness?.ok)
  return checks.filter(check => check.key !== 'plane_running').every(check => check.ok)
}
// Resuming and releasing a hold reduce protection, so the plane accepts them only
// from the owner's operator session on his Mac (G09 F1). The console shows the command.
export function operatorCommand(status, ...args) {
  const environment = ['staging', 'production'].includes(status?.environment) ? status.environment : '<staging|production>'
  return [OPERATOR_SCRIPT, environment, ...args].join(' ')
}

// Requests move through these states in order before they settle; the console
// draws them as one pipeline so a stuck stage is visible without reading codes.
export const PIPELINE_STATUSES = ['approval_recorded', 'processing', 'validating', 'preserving', 'finalizing', 'outcome_unknown']

export function pipelineStages(status) {
  const backlog = status?.backlog || {}
  return PIPELINE_STATUSES.map(key => ({ key, count: Number(backlog[key] || 0) }))
}

export function inFlightCount(status) {
  return pipelineStages(status).reduce((sum, stage) => sum + stage.count, 0)
}

// One word for the whole service, decided in order of what an operator must
// hear first: nothing works if the plane cannot be reached or the service is off.
export function serviceVerdict(status) {
  if (!status) return 'unknown'
  if (status.enabled === false) return 'disabled'
  const plane = status.plane || {}
  if (plane.reachable === false) return 'unreachable'
  if (plane.state === 'paused') return 'paused'
  if (plane.state === 'degraded') return 'degraded'
  if (plane.state === 'running') return status.readiness?.ok === false ? 'running_with_issues' : 'healthy'
  return 'unknown'
}

export function verdictTone(verdict) {
  return { healthy: 'success', running_with_issues: 'warning', degraded: 'warning', paused: 'warning', unreachable: 'error', disabled: 'neutral', unknown: 'neutral' }[verdict] || 'neutral'
}

export function failingChecks(status) {
  return (status?.readiness?.checks || []).filter(check => !check.ok)
}

// Resume only has an effect when the plane is not running, so the console
// offers it only then; pause stays available to re-record a sharper reason.
export function canOfferResume(status) {
  const state = status?.plane?.state
  return Boolean(state) && state !== 'running'
}

export function hasSecurityKey(status, keys = []) {
  if (Array.isArray(keys) && keys.length > 0) return true
  return Boolean(status?.viewer?.has_security_key)
}

/**
 * Everything that currently waits on an operator, most urgent first. Each item
 * names its own target section so the queue can jump straight to the control.
 */
export function attentionItems({ status, changes = [], securityKeys = [], isEmergency = false, now = new Date() } = {}) {
  if (!status) return []
  const items = []
  if (!hasSecurityKey(status, securityKeys)) {
    items.push({ id: 'security_key', kind: 'security_key', tone: 'error', section: 'keys' })
  }
  if (status.plane?.reachable === false) {
    items.push({ id: 'plane_unreachable', kind: 'plane_unreachable', tone: 'error', section: 'control', detail: status.plane?.error || null })
  }
  if (status.plane?.state === 'paused' && !status.notice) {
    items.push({ id: 'paused_without_notice', kind: 'paused_without_notice', tone: 'warning', section: 'notices' })
  }
  if (!isEmergency) {
    const attention = Number(status.attention_required || 0)
    if (attention > 0) items.push({ id: 'requests_attention', kind: 'requests_attention', tone: 'warning', section: 'requests', count: attention })
    for (const change of changes) {
      if (change.status === 'proposed') items.push({ id: `change_approve_${change.id}`, kind: 'change_approve', tone: 'info', section: 'changes', change })
      else if (change.status === 'approved' && canExecuteChange(change, now)) items.push({ id: `change_execute_${change.id}`, kind: 'change_execute', tone: 'info', section: 'changes', change })
    }
  }
  const failing = failingChecks(status).filter(check => check.key !== 'security_key'
    && !(check.key === 'plane_reachable' && status.plane?.reachable === false)
    && !(check.key === 'plane_running' && status.plane?.state !== 'running'))
  if (failing.length) items.push({ id: 'readiness', kind: 'readiness', tone: 'warning', section: 'health', checks: failing })
  return items
}

/**
 * The recovery path shown while the service is paused. "done" is derived from
 * server state wherever the server knows it; the regulator notice is only known
 * once marked sent here. The last step, the owner's resume, ends the list.
 */
export function recoverySteps({ status, incident = null } = {}) {
  return [
    { key: 'notice', done: Boolean(status?.notice), section: 'notices' },
    { key: 'regulator', done: Boolean(incident?.sent_at), section: 'incident', optional: true },
    { key: 'readiness', done: readyForResume(status), section: 'health' },
    { key: 'operator', done: false, section: 'control' },
  ]
}

export function auditActionKey(action) {
  return String(action || '').replace(/^evidence\./, '').replace(/\./g, '_')
}

export function activeHolds(holds = []) {
  return holds.filter(hold => !hold.released_at)
}

export function activeNotices(notices = []) {
  return notices.filter(notice => !notice.cleared_at)
}
