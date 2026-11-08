import { computed, onBeforeUnmount, onMounted, ref, toValue, watch } from 'vue'
import { mcpApi } from '~/api/mcp'
import { readMcpConsent, readMcpContinuation } from '~/lib/mcp/contracts.js'
import { copyMcpAuthority, mcpGrantValues } from '~/lib/mcp/authority.js'
import { mcpError, sanitizeMcpError } from '~/lib/mcp/errors.js'
import { isMcpUuid } from '~/lib/mcp/privacy.js'
import { takeMcpHandoff } from '~/lib/mcp/handoff.js'
import { useMcpSession } from './useMcpSession'

export function useMcpConsent(requestId, { navigate = url => window.location.replace(url) } = {}) {
  const session = useMcpSession()
  const consent = ref(null)
  const error = ref(null)
  const pending = ref(false)
  const continuing = ref(false)
  const ready = ref(false)
  let handoff = null
  let decisionToken = null
  let boundSession = null
  let expiryTimer = null
  let controller = null
  let disposed = false

  function clearSecrets() {
    handoff = null
    decisionToken = null
    boundSession = null
    clearTimeout(expiryTimer)
    controller?.abort()
    controller = null
  }

  function fail(code) {
    clearSecrets()
    consent.value = null
    error.value = mcpError(code)
  }

  function expire() {
    fail('expired')
  }

  function bind() {
    if (pending.value || consent.value || error.value || !ready.value) return Promise.resolve()
    if (!handoff || !isMcpUuid(toValue(requestId))) {
      fail('invalid_link')
      return Promise.resolve()
    }
    pending.value = true
    controller = new AbortController()
    const value = handoff
    handoff = null
    return Promise.resolve().then(() => {
      boundSession = session.snapshot()
      return session.execute(options => mcpApi.bind(toValue(requestId), value, options), controller.signal, boundSession)
    }).then(response => {
      if (disposed) return
      const safe = readMcpConsent(response, {
        requestId: toValue(requestId), actorId: boundSession.actorId,
        resource: session.resource, issuer: session.issuer,
      })
      if (Date.parse(safe.expires_at) <= Date.now()) throw mcpError('expired')
      decisionToken = response.decision_token
      response.decision_token = null
      consent.value = safe
      expiryTimer = setTimeout(expire, Math.min(Date.parse(safe.expires_at) - Date.now(), 2147483647))
    }).catch(cause => {
      if (disposed) return
      clearSecrets()
      error.value = sanitizeMcpError(cause)
    }).finally(() => { pending.value = false })
  }

  function decide(decision, authority, replacement = null) {
    if (pending.value || continuing.value || !consent.value || error.value) return Promise.resolve()
    if (!boundSession || !session.isCurrent(boundSession)) {
      fail('session_changed')
      return Promise.resolve()
    }
    if (Date.parse(consent.value.expires_at) <= Date.now()) {
      expire()
      return Promise.resolve()
    }
    let body
    try {
      body = { decision, decision_token: decisionToken }
      if (!['approve', 'deny'].includes(decision) || !decisionToken) throw mcpError('invalid_request')
      if (decision === 'approve') {
        body.authority = copyMcpAuthority(authority)
        const selectableGrants = consent.value.requested_grants.map(grant => grant.value)
        if (mcpGrantValues(body.authority).some(value => !selectableGrants.includes(value))) {
          throw mcpError('invalid_authority')
        }
        if (replacement) {
          if (replacement.client.id !== consent.value.client.id || replacement.revoked_at || replacement.client.revoked) {
            throw mcpError('invalid_authority')
          }
          body.connection_id = replacement.id
          body.consent_version = replacement.consent_version
        }
      }
    } catch (cause) {
      error.value = sanitizeMcpError(cause)
      return Promise.resolve()
    }
    pending.value = true
    decisionToken = null
    controller = new AbortController()
    return session.execute(options => mcpApi.decide(toValue(requestId), body, options), controller.signal, boundSession)
      .then(response => {
        if (disposed) return
        const url = readMcpContinuation(response, consent.value, decision)
        clearSecrets()
        continuing.value = true
        window.__formyMcpContinuing = true
        try {
          navigate(url)
        } catch {
          continuing.value = false
          delete window.__formyMcpContinuing
          throw mcpError('continuation_failed')
        }
      }).catch(cause => {
        if (disposed) return
        clearSecrets()
        consent.value = null
        const safe = sanitizeMcpError(cause)
        error.value = safe.code === 'network_error' || safe.code === 'server_error'
          ? mcpError('decision_uncertain') : safe
      }).finally(() => {
        body.decision_token = null
        pending.value = false
      })
  }

  watch(() => session.generation.value, () => {
    if (boundSession) fail('session_changed')
  }, { flush: 'sync' })
  watch(() => toValue(requestId), () => fail('invalid_link'), { flush: 'sync' })

  onMounted(() => {
    handoff = takeMcpHandoff(toValue(requestId))
    ready.value = true
    if (!handoff) error.value = mcpError('invalid_link')
    window.addEventListener('pagehide', expire)
  })
  onBeforeUnmount(() => {
    disposed = true
    clearSecrets()
    window.removeEventListener('pagehide', expire)
  })

  return { session, consent, error: computed(() => error.value || session.problem.value), pending, continuing, ready, bind, decide }
}
