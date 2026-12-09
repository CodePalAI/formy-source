export const EVIDENCE_PRACTICE_STATEMENT_PATH = '/legal/protected-evidence-practice-statement'

export function isProtectedEvidence(formOrEvidence) {
  const evidence = formOrEvidence?.evidence || formOrEvidence
  return evidence?.profile === 'protected'
}

export function isPageFramed(win = globalThis.window) {
  if (!win) return false
  try {
    return win.top !== win.self
  } catch {
    return true
  }
}

export function buildEvidenceAnswerPayload(evidence, { capacityAcknowledged = false, framed = false } = {}) {
  if (evidence?.profile !== 'protected') return null
  return {
    binding: evidence.binding,
    capacity_acknowledged: evidence.capacity_statement ? Boolean(capacityAcknowledged) : true,
    framed: Boolean(framed),
  }
}

export function shouldSkipCustomSurfaceCode(form) {
  return form?.evidence?.profile === 'protected'
}

// Server-decided: the service is enabled and this workspace is in the pilot or
// holds a grant. Anything else (including a missing field) is "not offered".
export function protectedSigningOffered(workspace) {
  return workspace?.protected_signing_offered === true
}

// A form already opted in keeps its controls visible so the owner can see why
// it is not protected any more and switch it back to standard.
export function showsEvidenceControls(workspace, form) {
  return protectedSigningOffered(workspace) || form?.signing_evidence_profile === 'protected'
}

const hasText = value => typeof value === 'string' && value.trim() !== ''

// Mirrors the server's CustomCodeTrigger: CSS always runs, JavaScript and code
// blocks only on a custom domain or a self-hosted install that allows them.
export function customCodeRunsOnForm(form, workspace, { selfHostedRunsCustomJs = false } = {}) {
  const settings = workspace?.settings || {}
  const workspaceDomains = Array.isArray(workspace?.custom_domains) ? workspace.custom_domains : []
  const jsRuns = hasText(form?.custom_domain) || workspaceDomains.some(Boolean) || selfHostedRunsCustomJs
  const css = hasText(settings.custom_css) || hasText(form?.custom_css)
  const js = hasText(settings.custom_code) || hasText(form?.custom_code)
  const blocks = (form?.properties || []).some(field => field?.type === 'nf-code' && hasText(field?.content))
  return css || (jsRuns && (js || blocks))
}

export function evidenceStatusKey(status) {
  if (status === 'completed') return 'completed'
  if (status === 'attention_required') return 'attention_required'
  if (['declined', 'expired', 'cancelled', 'superseded', 'failed'].includes(status)) return 'ended'
  return 'pending'
}

export function evidenceLevelLabelKey(evidence) {
  if (evidence?.profile !== 'protected') return 'standard'
  if (evidence.status === 'completed') return 'protected'
  return evidenceStatusKey(evidence.status) === 'ended' ? 'incomplete' : 'pending'
}

export function nextCopyPollDelay(previousDelay = 0) {
  if (!previousDelay) return 2000
  return Math.min(Math.round(previousDelay * 1.6), 15000)
}
