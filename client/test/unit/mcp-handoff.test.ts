import { afterEach, describe, expect, it, vi } from 'vitest'
import { initializeMcpHandoff, MCP_HANDOFF_SCRIPT } from '~/lib/mcp/handoff.js'
import { isMcpConsentDestination } from '~/lib/mcp/privacy.js'
import { isPostAuthLandingUrl, resolvePostAuthDestination } from '~/lib/auth/post-auth-destination'
import { HANDOFF, REQUEST_ID } from '../utils/mcp-fixtures'

function browser(initial: string) {
  const events = new Map<string, () => void>()
  const replacement = vi.fn()
  const location = new URL(initial)
  const value = {
    location: Object.assign(location, { replace: replacement }),
    history: { replaceState: vi.fn((_state: unknown, _title: string, next: string) => { location.href = new URL(next, location).href }) },
    setTimeout: vi.fn(() => 1),
    clearTimeout: vi.fn(),
    addEventListener: vi.fn((name: string, listener: () => void) => events.set(name, listener)),
    localStorage: { setItem: vi.fn(() => { throw new Error('Must not persist') }) },
    sessionStorage: { setItem: vi.fn(() => { throw new Error('Must not persist') }) },
    __formyMcpPrivate: undefined as boolean | undefined,
    __formyMcpHandoff: undefined as { take: (id: string) => string | null; clear: () => void } | undefined,
  }
  return { value, events }
}

afterEach(() => vi.unstubAllGlobals())

describe('Pre-Nuxt MCP handoff boundary', () => {
  it('removes the fragment and extra query data before routing while retaining a one-shot closure only', () => {
    const { value } = browser(`https://formy.example/settings/mcp/consent?request_id=${REQUEST_ID}&redirect=https://attacker.example#handoff=${HANDOFF}`)
    initializeMcpHandoff(value)
    expect(value.history.replaceState).toHaveBeenCalledWith(null, '', `/settings/mcp/consent?request_id=${REQUEST_ID}`)
    expect(value.location.hash).toBe('')
    expect(value.__formyMcpPrivate).toBe(true)
    expect(Object.keys(value)).not.toContain('__formyMcpHandoff')
    expect(value.localStorage.setItem).not.toHaveBeenCalled()
    expect(value.sessionStorage.setItem).not.toHaveBeenCalled()
    const consume = value.__formyMcpHandoff!
    expect(consume.take(REQUEST_ID)).toBe(HANDOFF)
    expect(consume.take(REQUEST_ID)).toBeNull()
    expect(value.__formyMcpHandoff).toBeUndefined()
  })

  it('serializes a self-contained inline head script with no secrets or storage', () => {
    expect(MCP_HANDOFF_SCRIPT).toContain('history.replaceState')
    expect(MCP_HANDOFF_SCRIPT).not.toMatch(/localStorage|sessionStorage|document.cookie|console\./)
    expect(MCP_HANDOFF_SCRIPT).not.toContain(HANDOFF)
  })

  it.each(['/Settings/MCP/Consent', '/settings/mcp/consent/', '/%73ettings/mcp/consent'])('scrubs recognizable route aliases before routing: %s', path => {
    const { value } = browser(`https://formy.example${path}?request_id=${REQUEST_ID}#handoff=${HANDOFF}`)
    initializeMcpHandoff(value)
    expect(value.location.pathname).toBe('/settings/mcp/consent')
    expect(value.location.hash).toBe('')
    expect(value.__formyMcpHandoff?.take(REQUEST_ID)).toBe(HANDOFF)
  })

  it('survives same-document sign-in/MFA without transferring a secret to their URLs', () => {
    const { value } = browser(`https://formy.example/settings/mcp/consent?request_id=${REQUEST_ID}#handoff=${HANDOFF}`)
    initializeMcpHandoff(value)
    value.history.replaceState(null, '', '/login')
    expect(value.location.href).not.toContain(HANDOFF)
    expect(value.__formyMcpPrivate).toBe(true)
    const destination = resolvePostAuthDestination({ intendedUrl: `/settings/mcp/consent?request_id=${REQUEST_ID}` })
    expect(destination).toBe(`/settings/mcp/consent?request_id=${REQUEST_ID}`)
    value.history.replaceState(null, '', String(destination))
    expect(value.__formyMcpHandoff?.take(REQUEST_ID)).toBe(HANDOFF)
  })

  it('fails closed after reload, document leave, timeout or mismatched request', () => {
    const first = browser(`https://formy.example/settings/mcp/consent?request_id=${REQUEST_ID}#handoff=${HANDOFF}`)
    initializeMcpHandoff(first.value)
    const reloaded = browser(first.value.location.href)
    initializeMcpHandoff(reloaded.value)
    expect(reloaded.value.__formyMcpHandoff?.take(REQUEST_ID)).toBeNull()
    first.events.get('pagehide')?.()
    expect(first.value.__formyMcpHandoff?.take(REQUEST_ID)).toBeNull()
    const mismatch = browser(`https://formy.example/settings/mcp/consent?request_id=${REQUEST_ID}#handoff=${HANDOFF}`)
    initializeMcpHandoff(mismatch.value)
    expect(mismatch.value.__formyMcpHandoff?.take('different')).toBeNull()
    expect(mismatch.value.__formyMcpHandoff).toBeUndefined()
  })

  it.each([
    '?request_id=invalid#handoff=' + HANDOFF,
    `?request_id=${REQUEST_ID}&request_id=${REQUEST_ID}#handoff=${HANDOFF}`,
    `?request_id=${REQUEST_ID}#handoff=short`,
    `?request_id=${REQUEST_ID}#handoff=${HANDOFF}&extra=x`,
    `?request_id=${REQUEST_ID}&handoff=${HANDOFF}`,
  ])('cleans a malformed link without binding it: %s', suffix => {
    const { value } = browser(`https://formy.example/settings/mcp/consent${suffix}`)
    initializeMcpHandoff(value)
    expect(value.location.href).not.toContain(HANDOFF)
    expect(value.location.hash).toBe('')
    expect(value.__formyMcpHandoff?.take(REQUEST_ID)).toBeNull()
  })

  it('navigates to a secret-free restart page if history replacement is refused', () => {
    const { value } = browser(`https://formy.example/settings/mcp/consent?request_id=${REQUEST_ID}#handoff=${HANDOFF}`)
    value.history.replaceState.mockImplementation(() => { throw new Error('History unavailable') })
    initializeMcpHandoff(value)
    expect(value.__formyMcpPrivate).toBe(true)
    expect(value.location.replace).toHaveBeenCalledWith('/settings/mcp/consent')
    expect(value.__formyMcpHandoff).toBeUndefined()
  })

  it('does not touch an unrelated page or its fragment', () => {
    const { value } = browser('https://formy.example/forms/create#field=hello')
    initializeMcpHandoff(value)
    expect(value.history.replaceState).not.toHaveBeenCalled()
    expect(value.__formyMcpPrivate).toBeUndefined()
  })
})

describe('MCP post-auth destination allowlist', () => {
  it('resumes only the exact secret-free consent request path, including after registration', () => {
    const path = `/settings/mcp/consent?request_id=${REQUEST_ID}`
    expect(isMcpConsentDestination(path)).toBe(true)
    expect(isPostAuthLandingUrl(path)).toBe(true)
    expect(resolvePostAuthDestination({ intendedUrl: path, isNewUser: true })).toBe(path)
  })

  it.each([
    `/settings/mcp/consent?request_id=${REQUEST_ID}#handoff=${HANDOFF}`,
    `/settings/mcp/consent?request_id=${REQUEST_ID}&handoff=${HANDOFF}`,
    `/settings/mcp/consent?request_id=${REQUEST_ID}&redirect=https://evil.example`,
    '/settings/mcp/consent?request_id=bad',
    '/settings/mcp',
    `//evil.example/settings/mcp/consent?request_id=${REQUEST_ID}`,
    `https://evil.example/settings/mcp/consent?request_id=${REQUEST_ID}`,
  ])('refuses unsafe or unrelated intended URLs: %s', path => {
    expect(isMcpConsentDestination(path)).toBe(false)
    expect(isPostAuthLandingUrl(path)).toBe(false)
  })
})
