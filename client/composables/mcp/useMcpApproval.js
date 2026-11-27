import { computed, onBeforeUnmount, onMounted, ref, shallowRef, toValue, watch } from 'vue'
import { mcpApi } from '~/api/mcp'
import { isMcpVerificationCode, readMcpApproval, readMcpOperationReceipt } from '~/lib/mcp/approval-contracts.js'
import { mcpError, sanitizeMcpError } from '~/lib/mcp/errors.js'
import { takeMcpHandoff } from '~/lib/mcp/handoff.js'
import { isMcpUuid } from '~/lib/mcp/privacy.js'
import { useMcpSession } from './useMcpSession'

const UNCERTAIN_ERRORS = new Set([
  'network_error', 'server_error', 'internal_failure', 'invalid_response', 'queue_unavailable',
  'provider_uncertain', 'provider_failure', 'payload_unavailable', 'session_changed',
])

export function useMcpApproval(approvalId) {
  const session = useMcpSession({ requireApprovals: true })
  const approval = shallowRef(null)
  const receipt = shallowRef(null)
  const error = shallowRef(null)
  const pending = ref(null)
  const ready = ref(false)
  const terminal = ref(false)
  const failedAttempts = ref(0)
  const attemptsExhausted = ref(false)
  let handoff = null
  let decisionToken = null
  let boundSession = null
  let controller = null
  let expiryTimer = null
  let disposed = false

  function clearSecrets() {
    handoff = null
    decisionToken = null
    boundSession = null
    clearTimeout(expiryTimer)
    controller?.abort()
    controller = null
  }

  function fail(code, status = 0) {
    clearSecrets()
    terminal.value = true
    approval.value = null
    receipt.value = null
    error.value = mcpError(code, status)
  }

  function expire() {
    if (receipt.value) return
    fail(pending.value && pending.value !== 'bind' ? 'decision_uncertain' : 'approval_expired')
  }

  function deadline(value) {
    const decision = Math.min(Date.parse(value.decision_expires_at), Date.parse(value.expires_at))
    return ['submission_export_snapshot', 'operation_cancellation'].includes(value.preview.kind)
      ? Math.min(decision, Date.parse(value.preview.expires_no_later_than))
      : decision
  }
  const decisionDeadline = computed(() => approval.value ? new Date(deadline(approval.value)).toISOString() : null)

  function bind() {
    if (disposed || pending.value || approval.value || terminal.value || !ready.value) return Promise.resolve()
    if (!handoff || !isMcpUuid(toValue(approvalId))) {
      fail('invalid_link')
      return Promise.resolve()
    }
    try {
      boundSession = session.snapshot()
    } catch (cause) {
      const safe = sanitizeMcpError(cause)
      fail(safe.code, safe.status)
      return Promise.resolve()
    }
    pending.value = 'bind'
    error.value = null
    controller = new AbortController()
    const secret = handoff
    handoff = null
    return session.execute(options => mcpApi.bindApproval(toValue(approvalId), secret, options), controller.signal, boundSession)
      .then(response => {
        if (disposed || terminal.value) return
        let safe
        let proof
        try {
          safe = readMcpApproval(response, { approvalId: toValue(approvalId), actorId: boundSession.actorId })
          proof = response.decision_token
        } finally {
          if (response && typeof response === 'object') delete response.decision_token
        }
        if (deadline(safe) <= Date.now()) throw mcpError('approval_expired')
        decisionToken = proof
        approval.value = safe
        expiryTimer = setTimeout(expire, Math.min(deadline(safe) - Date.now(), 2147483647))
      }).catch(cause => {
        if (!disposed && !terminal.value) {
          const safe = sanitizeMcpError(cause)
          fail(safe.code, safe.status)
        }
      }).finally(() => { pending.value = null })
  }

  const canDecide = computed(() => !!approval.value && !receipt.value && !terminal.value && !pending.value && session.available.value)
  const canApprove = computed(() => canDecide.value && !attemptsExhausted.value)

  function decide(decision, verification = {}) {
    if (!canDecide.value || (decision === 'approve' && !canApprove.value)) return Promise.resolve()
    if (!['approve', 'deny'].includes(decision)) {
      fail('invalid_input')
      return Promise.resolve()
    }
    if (!boundSession || !session.isCurrent(boundSession)) {
      fail('session_changed')
      return Promise.resolve()
    }
    if (deadline(approval.value) <= Date.now()) {
      expire()
      return Promise.resolve()
    }
    const body = { decision, decision_token: decisionToken }
    if (decision === 'approve') {
      const password = verification.password
      const code = verification.two_factor_code
      if (typeof password !== 'string' || !password || new TextEncoder().encode(password).length > 1024
        || (approval.value.verification.two_factor_required && !isMcpVerificationCode(code))) {
        error.value = mcpError('verification_input_required')
        return Promise.resolve()
      }
      body.password = password
      if (approval.value.verification.two_factor_required) body.two_factor_code = code
    }
    let proof = decisionToken
    decisionToken = null
    const bound = approval.value
    pending.value = decision
    error.value = null
    controller = new AbortController()
    return session.execute(options => mcpApi.decideApproval(toValue(approvalId), body, options), controller.signal, boundSession)
      .then(response => {
        if (disposed || terminal.value) return
        const safe = readMcpOperationReceipt(response, bound, decision)
        clearSecrets()
        terminal.value = true
        receipt.value = safe
      }).catch(cause => {
        if (disposed || terminal.value) return
        const safe = sanitizeMcpError(cause)
        if (decision === 'approve' && ((safe.code === 'reauthentication_required' && safe.status === 403)
          || (safe.code === 'too_many_attempts' && safe.status === 429))) {
          decisionToken = proof
          if (safe.code === 'reauthentication_required') failedAttempts.value += 1
          attemptsExhausted.value = safe.code === 'too_many_attempts' || failedAttempts.value >= 5
          error.value = mcpError(attemptsExhausted.value ? 'too_many_attempts' : safe.code, safe.status)
          return
        }
        fail(UNCERTAIN_ERRORS.has(safe.code) ? 'decision_uncertain' : safe.code, safe.status)
      }).finally(() => {
        proof = null
        delete body.password
        delete body.two_factor_code
        delete body.decision_token
        pending.value = null
      })
  }

  watch(() => session.generation.value, () => {
    if (boundSession || approval.value || receipt.value) {
      fail(pending.value && pending.value !== 'bind' ? 'decision_uncertain' : 'session_changed')
    }
  }, { flush: 'sync' })
  watch(() => toValue(approvalId), () => fail('invalid_link'), { flush: 'sync' })
  onMounted(() => {
    handoff = takeMcpHandoff(toValue(approvalId), 'approval')
    ready.value = true
    if (!handoff || !isMcpUuid(toValue(approvalId))) fail('invalid_link')
    window.addEventListener('pagehide', expire)
  })
  onBeforeUnmount(() => {
    disposed = true
    clearSecrets()
    terminal.value = true
    approval.value = null
    receipt.value = null
    window.removeEventListener('pagehide', expire)
  })

  return {
    session, approval, receipt, pending, ready, terminal, failedAttempts, attemptsExhausted, canDecide, canApprove, decisionDeadline,
    error: computed(() => error.value || session.problem.value), bind, decide,
  }
}
