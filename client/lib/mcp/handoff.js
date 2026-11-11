// Runs synchronously in <head>, before Nuxt, routing, error capture or analytics.
// Keep self-contained: the same function is serialized into the initial HTML.
export function initializeMcpHandoff(browser) {
  let path = browser.location.pathname.toLowerCase()
  try {
    path = decodeURIComponent(path).toLowerCase()
  } catch {
    // Recognizable private routes stay private even with malformed encoding.
  }
  if (!/^\/settings\/mcp(?:\/|$)/.test(path)) return
  browser.__formyMcpPrivate = true
  const approval = /^\/settings\/mcp\/approvals(?:\/|$)/.test(path)
  if (!approval && path !== '/settings/mcp/consent' && path !== '/settings/mcp/consent/') return

  let fragment = browser.location.hash
  const parameters = new URLSearchParams(browser.location.search)
  const ids = approval
    ? [path.match(/^\/settings\/mcp\/approvals\/([^/]+)\/?$/)?.[1]]
    : parameters.getAll('request_id')
  const requestId = ids.length === 1 && ids[0]?.length === 36 && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(ids[0])
    ? ids[0] : null
  const kind = approval ? 'approval' : 'consent'
  const destination = approval
    ? '/settings/mcp/approvals/' + (requestId || 'invalid')
    : '/settings/mcp/consent' + (requestId ? '?request_id=' + requestId : '')

  try {
    browser.history.replaceState(null, '', destination)
  } catch {
    // Do not boot an instrumented app with the secret still in its location.
    browser.location.replace(approval ? '/settings/mcp/approvals/invalid' : '/settings/mcp/consent')
    return
  }

  let match = (approval ? /^#handoff=([a-f0-9]{64})$/ : /^#handoff=([A-Za-z0-9]{64})$/).exec(fragment)
  let pending = requestId && match ? { requestId, handoff: match[1] } : null
  fragment = null
  match = null
  const capturedAt = Date.now()
  const lifetimeMs = (approval ? 15 : 10) * 60 * 1000
  const clear = () => { pending = null }
  const lifetime = browser.setTimeout(clear, lifetimeMs)
  browser.addEventListener('pagehide', clear, { once: true })
  Object.defineProperty(browser, '__formyMcpHandoff', {
    configurable: true,
    enumerable: false,
    value: {
      take(id, purpose = 'consent') {
        const value = pending
        clear()
        browser.clearTimeout(lifetime)
        delete browser.__formyMcpHandoff
        return purpose === kind && value?.requestId === id && Date.now() - capturedAt < lifetimeMs ? value.handoff : null
      },
      clear,
    },
  })
}

export const MCP_HANDOFF_SCRIPT = `(${initializeMcpHandoff.toString()})(window)`

export function takeMcpHandoff(requestId, purpose = 'consent') {
  return typeof window === 'undefined' ? null : window.__formyMcpHandoff?.take(requestId, purpose) ?? null
}
