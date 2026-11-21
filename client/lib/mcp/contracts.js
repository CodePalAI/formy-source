import { copyMcpAuthority, emptyMcpAuthority, equalMcpAuthority } from './authority.js'
import { mcpError } from './errors.js'
import { isMcpUuid } from './privacy.js'
import { matchesEntire } from './closed-contract.js'

const CATEGORIES = new Set(['administrative', 'destructive', 'financial', 'egress', 'disclosure', 'domain'])
const AUTH_METHODS = new Set(['none', 'client_secret_basic', 'client_secret_post'])
const SECRET = /^[A-Za-z0-9]{64}$/
const GRANT_SCOPE = /^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+$/

function assert(condition) {
  if (!condition) throw mcpError('invalid_response')
}

function timestamp(value) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value))
}

function readClient(value, consent = false) {
  assert(value && isMcpUuid(value.id) && typeof value.name === 'string' && value.metadata_trusted === false)
  if (consent) {
    assert(AUTH_METHODS.has(value.token_endpoint_auth_method) && ['web', 'native'].includes(value.application_type))
    return {
      id: value.id, name: value.name, metadata_trusted: false,
      token_endpoint_auth_method: value.token_endpoint_auth_method, application_type: value.application_type,
    }
  }
  assert(typeof value.revoked === 'boolean')
  return { id: value.id, name: value.name, metadata_trusted: false, revoked: value.revoked }
}

export function readMcpConsent(response, { requestId, actorId, resource, issuer }) {
  assert(response?.request_id === requestId && isMcpUuid(requestId))
  assert(SECRET.test(response.decision_token) && timestamp(response.expires_at))
  assert(Number.isSafeInteger(response.actor?.id) && response.actor.id === actorId && typeof response.actor.name === 'string')
  assert(response.resource === resource && response.issuer === issuer && resource && issuer)
  assert(response.consent_is_operation_approval === false)
  assert(equalMcpAuthority(response.default_authority, emptyMcpAuthority()))
  assert(Array.isArray(response.requested_scopes) && response.requested_scopes.includes('mcp:use')
    && response.requested_scopes.every(scope => scope === 'mcp:use' || matchesEntire(scope, GRANT_SCOPE))
    && new Set(response.requested_scopes).size === response.requested_scopes.length)
  const selectableScopes = response.requested_scopes.filter(scope => scope !== 'mcp:use')
  assert(Array.isArray(response.requested_grants) && response.requested_grants.length === selectableScopes.length)
  assert(new Set(response.requested_grants.map(grant => grant?.value)).size === response.requested_grants.length)
  const client = readClient(response.client, true)
  const requestedGrants = response.requested_grants.map(grant => {
    assert(typeof grant?.value === 'string' && selectableScopes.includes(grant.value)
      && CATEGORIES.has(grant.category) && grant.default_granted === false)
    return { value: grant.value, category: grant.category, default_granted: false }
  })
  assert(isRegisteredMcpCallback(response.redirect_uri, client.application_type))
  return {
    request_id: requestId,
    expires_at: response.expires_at,
    actor: { id: response.actor.id, name: response.actor.name },
    client, resource, issuer,
    redirect_uri: response.redirect_uri,
    requested_scopes: [...response.requested_scopes],
    requested_grants: requestedGrants,
    consent_is_operation_approval: false,
  }
}

export function readMcpConnection(value) {
  assert(value && isMcpUuid(value.id) && Number.isSafeInteger(value.consent_version) && value.consent_version > 0)
  assert(timestamp(value.consented_at) && timestamp(value.consent_expires_at))
  assert(value.revoked_at === null || timestamp(value.revoked_at))
  assert(value.last_used_at === null || timestamp(value.last_used_at))
  assert(typeof value.reauthorization_required === 'boolean')
  return {
    id: value.id, client: readClient(value.client),
    consent_version: value.consent_version,
    authority: copyMcpAuthority(value.authority),
    consented_at: value.consented_at, consent_expires_at: value.consent_expires_at,
    revoked_at: value.revoked_at, last_used_at: value.last_used_at,
    reauthorization_required: value.reauthorization_required,
  }
}

export function readMcpConnections(value) {
  assert(Array.isArray(value?.connections) && typeof value.has_more === 'boolean')
  assert(value.capabilities === undefined || typeof value.capabilities?.draft_authoring === 'boolean')
  return {
    connections: value.connections.map(readMcpConnection),
    has_more: value.has_more,
    capabilities: { draft_authoring: value.capabilities?.draft_authoring === true },
  }
}

export function isRegisteredMcpCallback(value, applicationType) {
  if (typeof value !== 'string' || /[\s\\]/.test(value)) return false
  try {
    const url = new URL(value)
    if (url.username || url.password || url.hash) return false
    if (url.protocol === 'https:') return !!url.hostname
    if (applicationType !== 'native') return false
    if (url.protocol === 'http:') return ['127.0.0.1', '[::1]'].includes(url.hostname)
    return /^[a-z][a-z0-9-]*(?:\.[a-z0-9-]+)+:$/.test(url.protocol)
  } catch {
    return false
  }
}

export function readMcpContinuation(response, consent, decision) {
  const expected = consent.redirect_uri
  assert(isRegisteredMcpCallback(expected, consent.client.application_type))
  assert(isRegisteredMcpCallback(response?.redirect_url, consent.client.application_type))
  const callback = new URL(expected)
  const redirect = new URL(response.redirect_url)
  assert(['protocol', 'hostname', 'port', 'pathname'].every(key => redirect[key] === callback[key]))
  assert(redirect.searchParams.getAll('iss').length === 1 && redirect.searchParams.get('iss') === consent.issuer)
  const additions = new Set(['code', 'error', 'error_description', 'state', 'iss'])
  const original = [...callback.searchParams]
  const actual = [...redirect.searchParams]
  assert(original.every(([key, value], index) => actual[index]?.[0] === key && actual[index]?.[1] === value))
  assert(actual.slice(original.length).every(([key]) => additions.has(key)))
  for (const key of additions) assert(redirect.searchParams.getAll(key).length <= 1)
  if (decision === 'approve') {
    assert(isMcpUuid(response.connection_id) && !!redirect.searchParams.get('code') && !redirect.searchParams.has('error'))
  } else {
    assert(response.connection_id === null && redirect.searchParams.get('error') === 'access_denied' && !redirect.searchParams.has('code'))
  }
  return response.redirect_url
}
