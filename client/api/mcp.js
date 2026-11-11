import { mcpError, sanitizeMcpError } from '~/lib/mcp/errors.js'
import { isMcpUuid } from '~/lib/mcp/privacy.js'
import { readMcpConnection, readMcpConnections } from '~/lib/mcp/contracts.js'
import { copyMcpAuthority } from '~/lib/mcp/authority.js'

function idPath(id) {
  if (!isMcpUuid(id)) throw mcpError('invalid_request')
  return id
}

// This transport intentionally bypasses the general API's refresh, logging and
// retry interceptors. A consent or operation decision must use its bound JWT.
function request(path, { token, baseURL, signal }, { method = 'GET', body, query } = {}) {
  if (!token || !baseURL) return Promise.reject(mcpError('access_denied', 401))
  return $fetch(path, {
    baseURL, method, body, query, signal,
    headers: {
      Accept: 'application/json', Authorization: `Bearer ${token}`, 'Cache-Control': 'no-store',
      ...(['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) ? { 'Content-Type': 'application/json' } : {}),
    },
    cache: 'no-store',
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    retry: 0,
    timeout: 30000,
  }).catch(error => { throw sanitizeMcpError(error) })
}

export const mcpApi = {
  bindApproval: (approvalId, handoff, options) => {
    const id = idPath(approvalId)
    if (typeof handoff !== 'string' || handoff.length !== 64 || !/^[a-f0-9]{64}$/.test(handoff)) throw mcpError('invalid_input')
    const body = { handoff }
    return request(`/mcp/approvals/${id}/bind`, options, { method: 'POST', body }).finally(() => { delete body.handoff })
  },
  decideApproval: (approvalId, data, options) => {
    const id = idPath(approvalId)
    if (!['approve', 'deny'].includes(data?.decision) || typeof data.decision_token !== 'string' || data.decision_token.length !== 64
      || !/^[a-f0-9]{64}$/.test(data.decision_token)) throw mcpError('invalid_input')
    const body = { decision: data.decision, decision_token: data.decision_token }
    if (data.decision === 'approve') {
      if ((data.password !== undefined && (typeof data.password !== 'string' || new TextEncoder().encode(data.password).length > 1024))
        || (data.two_factor_code !== undefined && (typeof data.two_factor_code !== 'string' || data.two_factor_code.length > 8))) {
        throw mcpError('invalid_input')
      }
      if (data.password !== undefined) body.password = data.password
      if (data.two_factor_code !== undefined) body.two_factor_code = data.two_factor_code
    }
    return request(`/mcp/approvals/${id}/decision`, options, { method: 'POST', body }).finally(() => {
      delete body.password
      delete body.two_factor_code
      delete body.decision_token
    })
  },
  bind: (requestId, handoff, options) => request(`/mcp/consent-requests/${idPath(requestId)}/bind`, options, {
    method: 'POST', body: { handoff },
  }),
  decide: (requestId, data, options) => {
    const body = { decision: data.decision, decision_token: data.decision_token }
    if (data.decision === 'approve') {
      body.authority = copyMcpAuthority(data.authority)
      if (data.connection_id !== undefined) {
        body.connection_id = idPath(data.connection_id)
        body.consent_version = data.consent_version
      }
    }
    return request(`/mcp/consent-requests/${idPath(requestId)}/decision`, options, { method: 'POST', body })
  },
  list: (page, options) => request('/mcp/connections', options, { query: { page } }).then(readMcpConnections),
  detail: (id, options) => request(`/mcp/connections/${idPath(id)}`, options).then(readMcpConnection),
  reduce: (id, data, options) => request(`/mcp/connections/${idPath(id)}/grants`, options, {
    method: 'PUT',
    body: { consent_version: data.consent_version, authority: copyMcpAuthority(data.authority) },
  }).then(readMcpConnection),
  revoke: (id, options) => request(`/mcp/connections/${idPath(id)}`, options, { method: 'DELETE' }),
}
