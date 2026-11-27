import { computed, onScopeDispose, ref, watch } from 'vue'
import { useCurrentActor } from '~/composables/useCurrentActor'
import { decodeJwtPayload } from '~/lib/auth/jwt.js'
import { mcpError, sanitizeMcpError } from '~/lib/mcp/errors.js'

let nextSession = 0

function configuredUri(value, originOnly = false) {
  if (typeof value !== 'string' || !value) return false
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password && !url.hash && !url.search
      && (!originOnly || url.origin === value)
  } catch {
    return false
  }
}

export function useMcpSession({ requireApprovals = false } = {}) {
  const config = useRuntimeConfig()
  const actor = useCurrentActor()
  const auth = useAuthStore()
  const generation = ref(0)
  const id = ++nextSession
  let disposed = false
  const enabled = computed(() => (config.public.mcp?.enabled === true || config.public.mcp?.enabled === 'true')
    && (!requireApprovals || config.public.mcp?.approvalsEnabled === true || config.public.mcp?.approvalsEnabled === 'true'))
  const resource = config.public.mcp?.resource || ''
  const issuer = config.public.mcp?.issuer || ''

  const origin = computed(() => {
    if (import.meta.server) return null
    try {
      const app = new URL(config.public.appUrl || window.location.origin)
      const api = new URL(config.public.apiBase || '/api', window.location.origin)
      if (app.origin !== window.location.origin || window.self !== window.top
        || !['http:', 'https:'].includes(api.protocol) || api.username || api.password) return null
      return api.origin
    } catch {
      return null
    }
  })

  const authenticated = computed(() => {
    const claims = decodeJwtPayload(actor.token.value)
    return actor.isAuthenticated.value && !actor.isLocalActorMode.value && !auth.isImpersonating
      && !claims?.impersonating && !claims?.admin_impersonating
      && Number.isSafeInteger(actor.user.value?.id) && actor.user.value.id > 0
      && String(claims?.sub) === String(actor.user.value.id)
  })
  const configured = computed(() => enabled.value && !!origin.value && configuredUri(resource) && configuredUri(issuer, true))
  const available = computed(() => configured.value && authenticated.value)
  const problem = computed(() => !configured.value ? mcpError('unavailable') : !authenticated.value ? mcpError('access_denied', 401) : null)
  const key = computed(() => ['mcp', id, generation.value])

  watch(() => [actor.token.value, actor.user.value?.id, actor.isLocalActorMode.value, auth.isImpersonating], () => {
    generation.value += 1
  }, { flush: 'sync' })
  onScopeDispose(() => { disposed = true })

  function snapshot() {
    if (disposed || !available.value) throw problem.value || mcpError('session_changed')
    return { token: actor.token.value, actorId: actor.user.value.id, generation: generation.value }
  }

  function isCurrent(captured) {
    return !disposed && available.value && captured.token === actor.token.value
      && captured.actorId === actor.user.value?.id && captured.generation === generation.value
  }

  function execute(operation, signal, expected = null) {
    return Promise.resolve().then(() => {
      const captured = expected || snapshot()
      if (!isCurrent(captured)) throw mcpError('session_changed')
      return operation({ token: captured.token, baseURL: origin.value, signal }).then(response => {
        if (!isCurrent(captured)) throw mcpError('session_changed')
        return response
      })
    }).catch(error => { throw sanitizeMcpError(error) })
  }

  return { actor, enabled, available, problem, key, generation, resource, issuer, snapshot, isCurrent, execute }
}
