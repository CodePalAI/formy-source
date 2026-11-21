import { afterEach, describe, expect, it, vi } from 'vitest'
import { initializeMcpHandoff, takeMcpHandoff } from '~/lib/mcp/handoff.js'
import { isMcpApprovalDestination } from '~/lib/mcp/privacy.js'
import { isPostAuthLandingUrl, resolvePostAuthDestination } from '~/lib/auth/post-auth-destination'

const approvalId = '01993000-0000-7000-8000-000000000004'
const handoff = 'a1'.repeat(32)
const path = `/settings/mcp/approvals/${approvalId}`

function browser(suffix = `#handoff=${handoff}`, route = path) {
  const events = new Map()
  const location = new URL(`https://formy.example${route}${suffix}`)
  const value = {
    location: Object.assign(location, { replace: vi.fn() }),
    history: { replaceState: vi.fn((_state, _title, next) => { location.href = new URL(next, location).href }) },
    addEventListener: vi.fn((name, callback) => events.set(name, callback)),
    setTimeout: vi.fn(() => 1), clearTimeout: vi.fn(),
    localStorage: { setItem: vi.fn() }, sessionStorage: { setItem: vi.fn() },
    __formyMcpPrivate: false,
    __formyMcpHandoff: undefined as { take: (id: string, purpose?: string) => string | null } | undefined,
  }
  vi.stubGlobal('window', value)
  initializeMcpHandoff(value)
  return { value, events }
}

afterEach(() => vi.unstubAllGlobals())

describe('Pre-Nuxt operation approval handoff', () => {
  it('removes the fragment, tracking/query values and router state before app startup', () => {
    const { value } = browser(`?_mcp_document=fixture&return=https://evil.example#handoff=${handoff}`)
    expect(value.history.replaceState).toHaveBeenCalledWith(null, '', path)
    expect(value.location.href).toBe(`https://formy.example${path}`)
    expect(value.__formyMcpPrivate).toBe(true)
    expect(Object.keys(value)).not.toContain('__formyMcpHandoff')
    expect(value.localStorage.setItem).not.toHaveBeenCalled()
    expect(value.sessionStorage.setItem).not.toHaveBeenCalled()
    expect(takeMcpHandoff(approvalId, 'approval')).toBe(handoff)
    expect(takeMcpHandoff(approvalId, 'approval')).toBeNull()
  })

  it('never confuses operation approval with connection consent', () => {
    browser()
    expect(takeMcpHandoff(approvalId)).toBeNull()
    expect(takeMcpHandoff(approvalId, 'approval')).toBeNull()
  })

  it.each([
    '#handoff=' + 'A1'.repeat(32), '#handoff=' + 'g'.repeat(64),
    '#handoff=short', `#handoff=${handoff}&other=value`, `?handoff=${handoff}`, '',
  ])('rejects malformed or misplaced secrets without retaining them: %s', suffix => {
    const { value } = browser(suffix)
    expect(value.location.search).toBe('')
    expect(value.location.hash).toBe('')
    expect(takeMcpHandoff(approvalId, 'approval')).toBeNull()
  })

  it('rejects malformed IDs and extra path segments on a secret-free approval page', () => {
    const { value } = browser(`#handoff=${handoff}`, '/settings/mcp/approvals/invalid/extra')
    expect(value.location.pathname).toBe('/settings/mcp/approvals/invalid')
    expect(value.location.hash).toBe('')
    expect(takeMcpHandoff(approvalId, 'approval')).toBeNull()
  })

  it('survives same-document login and MFA without transferring the secret', () => {
    const { value } = browser()
    value.history.replaceState(null, '', '/login')
    expect(resolvePostAuthDestination({ intendedUrl: path })).toBe(path)
    expect(resolvePostAuthDestination({ intendedUrl: path, isNewUser: true })).toBe(path)
    value.history.replaceState(null, '', path)
    expect(takeMcpHandoff(approvalId, 'approval')).toBe(handoff)
  })

  it('fails closed after leaving the document or timing out', () => {
    const { value, events } = browser()
    events.get('pagehide')()
    expect(takeMcpHandoff(approvalId, 'approval')).toBeNull()
    const timed = browser()
    timed.value.setTimeout.mock.calls[0][0]()
    expect(takeMcpHandoff(approvalId, 'approval')).toBeNull()
    expect(value.setTimeout).toHaveBeenCalledWith(expect.any(Function), 15 * 60 * 1000)
  })
})

describe('Approval post-auth return allowlist', () => {
  it('accepts only the exact fragment-free approval path', () => {
    expect(isMcpApprovalDestination(path)).toBe(true)
    expect(isPostAuthLandingUrl(path)).toBe(true)
  })

  it.each([
    `${path}#handoff=${handoff}`, `${path}?return=/home`, `${path}/`,
    '/settings/mcp/approvals', '/settings/mcp/approvals/invalid',
    `//evil.example${path}`, `https://evil.example${path}`,
  ])('rejects %s', value => {
    expect(isMcpApprovalDestination(value)).toBe(false)
    expect(isPostAuthLandingUrl(value)).toBe(false)
  })
})
