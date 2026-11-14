export const MCP_CONSENT_PATH = '/settings/mcp/consent'

export function isMcpPage(value) {
  let path = typeof value === 'string' ? value.split(/[?#]/)[0] : value?.path || ''
  try {
    path = decodeURIComponent(path)
  } catch {
    // A malformed encoding must not bypass an otherwise recognizable route.
  }
  return /^\/settings\/mcp(?:\/|$)/i.test(path)
}

export function isMcpRequest(value) {
  if (typeof value !== 'string') return false
  try {
    return /^\/mcp(?:\/|$)/i.test(new URL(value, 'https://formy.invalid').pathname)
  } catch {
    return false
  }
}

export function mcpTelemetryBlocked() {
  return typeof window !== 'undefined'
    && (window.__formyMcpPrivate === true || isMcpPage(window.location?.pathname))
}

export function mcpContinuationInProgress() {
  return mcpTelemetryBlocked() && window.__formyMcpContinuing === true
}

export function isMcpUuid(value) {
  return typeof value === 'string' && value.length === 36
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
}

export function isMcpConsentDestination(value) {
  if (typeof value !== 'string') return false
  const match = value.match(/^\/settings\/mcp\/consent\?request_id=([^&#]+)$/)
  return !!match && isMcpUuid(match[1])
}

export function isMcpApprovalDestination(value) {
  if (typeof value !== 'string') return false
  const match = value.match(/^\/settings\/mcp\/approvals\/([^/?#]+)$/)
  return !!match && isMcpUuid(match[1])
}

export function isMcpAuthDestination(value) {
  return isMcpConsentDestination(value) || isMcpApprovalDestination(value)
}
