export const MCP_OPERATION_FAILURES = [
  'invalid_input', 'forbidden', 'not_found', 'limit_exceeded', 'idempotency_conflict',
  'approval_expired', 'approval_consumed', 'invalid_approval', 'stale_proposal',
  'reauthentication_required', 'too_many_attempts', 'revoked', 'expired', 'cancelled',
  'lease_lost', 'invalid_state', 'not_configured', 'provider_failure', 'provider_uncertain',
  'queue_unavailable', 'result_expired', 'payload_unavailable', 'internal_failure',
]

const SERVER_CODES = new Set([
  'invalid_request', 'access_denied', 'consent_conflict', 'invalid_scope',
  'invalid_target', 'not_found', 'request_limit_exceeded', 'server_error',
  ...MCP_OPERATION_FAILURES,
])

const LOCAL_CODES = new Set([
  'invalid_response', 'invalid_link', 'session_changed', 'expired',
  'unavailable', 'network_error', 'decision_uncertain', 'invalid_authority', 'continuation_failed',
  'unsupported_preview', 'verification_input_required',
])

export function mcpError(code, status = 0) {
  const error = new Error(SERVER_CODES.has(code) || LOCAL_CODES.has(code) ? code : 'server_error')
  error.code = error.message
  error.status = status
  return error
}

// FetchError retains request options (including bearer and decision secrets).
// Only these bounded machine codes may escape the transport into UI/query state.
export function sanitizeMcpError(error) {
  if (LOCAL_CODES.has(error?.code) || SERVER_CODES.has(error?.code)) return mcpError(error.code, error.status)
  const status = error?.response?.status ?? error?.statusCode ?? error?.status ?? 0
  const code = error?.data?.error ?? error?.response?._data?.error
  if (status === 401) return mcpError('access_denied', status)
  if (SERVER_CODES.has(code)) return mcpError(code, status)
  return mcpError(status ? 'server_error' : 'network_error', status)
}

export function mcpErrorKey(error) {
  return `mcp.errors.${sanitizeMcpError(error).code}`
}
