// Assistants whose OAuth client profiles Formy's production allowlist accepts
// (infra/terraform/mcp-client-profiles.json). Adding one here without a
// matching profile would send customers into a consent flow that is refused.
export const MCP_VENDORS = ['claude', 'chatgpt', 'cursor', 'vscode', 'claude-code']

export const MCP_SERVER_NAME = 'formy'

export const CLAUDE_CONNECTORS_URL = 'https://claude.ai/customize/connectors'
export const CLAUDE_ORG_CONNECTORS_URL = 'https://claude.ai/admin-settings/connectors'
export const CHATGPT_URL = 'https://chatgpt.com'
export const CHATGPT_PLUGINS_URL = 'https://chatgpt.com/plugins'

export function mcpServerUrl(resource, origin) {
  const configured = typeof resource === 'string' ? resource.trim() : ''
  if (/^https?:\/\//.test(configured)) return configured
  return String(origin || '').replace(/\/+$/, '') + '/mcp'
}

function base64(text) {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

// https://cursor.com/docs/mcp/install-links: the config is the server entry
// itself, not wrapped in its name.
export function cursorInstallUrl(url) {
  return 'cursor://anysphere.cursor-deeplink/mcp/install?name=' + encodeURIComponent(MCP_SERVER_NAME)
    + '&config=' + encodeURIComponent(base64(JSON.stringify({ url })))
}

export function cursorConfig(url) {
  return JSON.stringify({ mcpServers: { [MCP_SERVER_NAME]: { url } } }, null, 2)
}

function vscodeServer(url) {
  return { name: MCP_SERVER_NAME, type: 'http', url }
}

// https://code.visualstudio.com/api/extension-guides/ai/mcp#create-an-mcp-installation-url
export function vscodeInstallUrl(url) {
  return 'vscode:mcp/install?' + encodeURIComponent(JSON.stringify(vscodeServer(url)))
}

export function vscodeCommand(url) {
  return `code --add-mcp '${JSON.stringify(vscodeServer(url))}'`
}

export function claudeCodeCommand(url) {
  return `claude mcp add --transport http ${MCP_SERVER_NAME} ${url}`
}

export function normalizeMcpVendor(value) {
  return MCP_VENDORS.includes(value) ? value : MCP_VENDORS[0]
}
