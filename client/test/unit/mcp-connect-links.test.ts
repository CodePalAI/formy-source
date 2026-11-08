import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  MCP_VENDORS, claudeCodeCommand, cursorConfig, cursorInstallUrl, mcpServerUrl, normalizeMcpVendor, vscodeCommand, vscodeInstallUrl,
} from '~/lib/mcp/vendors.js'

const URL_ = 'https://formy.co.il/mcp'

describe('MCP connect links', () => {
  it('prefers the configured resource and otherwise derives /mcp from the origin', () => {
    expect(mcpServerUrl(URL_, 'https://ignored.example')).toBe(URL_)
    expect(mcpServerUrl('', 'https://formy.co.il/')).toBe(URL_)
    expect(mcpServerUrl(undefined, 'http://localhost:3300')).toBe('http://localhost:3300/mcp')
    expect(mcpServerUrl('/relative', 'https://formy.co.il')).toBe(URL_)
  })

  it('builds a Cursor deeplink whose config is the bare server entry, base64 encoded', () => {
    const link = new URL(cursorInstallUrl(URL_))
    expect(link.protocol).toBe('cursor:')
    expect(link.host).toBe('anysphere.cursor-deeplink')
    expect(link.pathname).toBe('/mcp/install')
    expect(link.searchParams.get('name')).toBe('formy')
    expect(JSON.parse(atob(link.searchParams.get('config')))).toEqual({ url: URL_ })
    expect(JSON.parse(cursorConfig(URL_))).toEqual({ mcpServers: { formy: { url: URL_ } } })
  })

  it('builds a VS Code install URL carrying an HTTP server definition', () => {
    const link = vscodeInstallUrl(URL_)
    expect(link.startsWith('vscode:mcp/install?')).toBe(true)
    expect(JSON.parse(decodeURIComponent(link.slice('vscode:mcp/install?'.length))))
      .toEqual({ name: 'formy', type: 'http', url: URL_ })
    expect(vscodeCommand(URL_)).toBe(`code --add-mcp '{"name":"formy","type":"http","url":"${URL_}"}'`)
  })

  it('gives Claude Code the documented HTTP transport command', () => {
    expect(claudeCodeCommand(URL_)).toBe(`claude mcp add --transport http formy ${URL_}`)
  })

  it('falls back to the first assistant for an unknown stored choice', () => {
    expect(normalizeMcpVendor('cursor')).toBe('cursor')
    expect(normalizeMcpVendor('gemini')).toBe(MCP_VENDORS[0])
    expect(normalizeMcpVendor(null)).toBe(MCP_VENDORS[0])
  })

  it('offers only assistants production has an OAuth client profile for', () => {
    const file = readFileSync(resolve(__dirname, '../../../infra/terraform/mcp-client-profiles.json'), 'utf8')
    const data = JSON.parse(file)
    const profiles = new Set((Array.isArray(data) ? data : data.profiles).map(profile => profile.id))
    const PROFILE = { 'claude': 'claude-hosted', 'chatgpt': 'chatgpt', 'cursor': 'cursor-desktop', 'vscode': 'vscode', 'claude-code': 'claude-code' }
    for (const vendor of MCP_VENDORS) expect(profiles.has(PROFILE[vendor]), vendor).toBe(true)
  })
})
