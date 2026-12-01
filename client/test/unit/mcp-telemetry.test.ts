import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { reactive } from 'vue'
import { isMcpPage, isMcpRequest, mcpTelemetryBlocked } from '~/lib/mcp/privacy.js'

const sentry = vi.hoisted(() => ({
  init: vi.fn(), browserTracingIntegration: vi.fn(), replayIntegration: vi.fn(), addEventProcessor: vi.fn(),
}))
vi.mock('@sentry/nuxt', () => sentry)
vi.mock('#app', () => ({ reloadNuxtApp: vi.fn(), clearError: vi.fn(), injectHead: vi.fn(), tryUseNuxtApp: vi.fn() }))

beforeEach(() => {
  vi.stubGlobal('window', { __formyMcpPrivate: true, location: { pathname: '/login', origin: 'https://formy.example' } })
  vi.stubGlobal('defineNuxtPlugin', value => value)
  vi.stubGlobal('useRuntimeConfig', vi.fn(() => { throw new Error('Telemetry initialized') }))
})
afterEach(() => vi.unstubAllGlobals())

describe('MCP-only telemetry isolation', () => {
  it('does not let aborted lazy prefetches overwrite a verified OAuth continuation', async () => {
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15', webdriver: false })
    window.location = { pathname: '/settings/mcp/consent', search: '?request_id=x', hash: '', origin: 'https://formy.example' }
    const { default: plugin } = await import('../../plugins/0.error-handler.client.js')
    const { reloadNuxtApp } = await import('#app')
    const navigationErrorHandlers = []
    const payload = reactive({ error: undefined, serverRendered: true })
    plugin.setup({
      payload,
      $router: { onError: handler => navigationErrorHandlers.push(handler), beforeResolve: vi.fn() },
      $config: { app: { baseURL: '/' } },
      hook: vi.fn(),
      runWithContext: fn => fn(),
    })
    window.__formyMcpContinuing = true
    const aborted = new Error('error loading dynamically imported module: /_nuxt/login.js')
    plugin.hooks['app:chunkError']({ error: aborted })
    navigationErrorHandlers.forEach(handler => handler(aborted, { fullPath: '/login' }))
    plugin.hooks['app:error'](new Error('Importing a module script failed.'))
    payload.error = new Error('Importing a module script failed.')
    expect(reloadNuxtApp).not.toHaveBeenCalled()
  })

  it('stays private through SPA login/MFA, independent of request URL', () => {
    expect(mcpTelemetryBlocked()).toBe(true)
    expect(isMcpPage('/settings/mcp/consent?request_id=anything')).toBe(true)
    expect(isMcpPage('/settings/mcp/approvals/id')).toBe(true)
    expect(isMcpPage('/Settings/MCP/Consent')).toBe(true)
    expect(isMcpPage('/%73ettings/mcp/consent')).toBe(true)
    expect(isMcpPage('/settings/mcp-example')).toBe(false)
    expect(isMcpRequest('https://api.example/mcp/connections')).toBe(true)
    expect(isMcpRequest('https://api.example/api/forms')).toBe(false)
  })

  it('disables even consented analytics sinks and their debug logs during SPA sign-in', async () => {
    vi.stubGlobal('useRuntimeConfig', () => ({ public: { env: 'local', amplitudeCode: 'fixture-code' } }))
    vi.stubGlobal('useCookieConsent', () => ({ analyticsAllowed: { value: true } }))
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    const { useAmplitude } = await import('../../composables/useAmplitude.js')
    useAmplitude().logEvent('login', { source: 'credentials' })
    useAmplitude().setUser({ id: 7, email: 'fixture@example.test' })
    expect(log).not.toHaveBeenCalled()
    log.mockRestore()
  })

  it('disables Sentry instrumentation and drops non-MCP selector/auth requests throughout the private document', async () => {
    vi.stubGlobal('useRuntimeConfig', () => ({ public: { env: 'local' } }))
    await import('../../sentry.client.config')
    const options = sentry.init.mock.calls[0][0]
    expect(options.enabled).toBe(false)
    expect(options.defaultIntegrations).toBe(false)
    expect(options.integrations).toEqual([])
    expect(sentry.browserTracingIntegration).not.toHaveBeenCalled()
    expect(sentry.replayIntegration).not.toHaveBeenCalled()
    expect(options.beforeBreadcrumb({ data: { url: '/api/open/forms/81' } })).toBeNull()
    expect(options.beforeSend({ request: { url: '/api/login' } }, {})).toBeNull()
    expect(options.beforeSendTransaction({ transaction: '/login' })).toBeNull()
  })

  it('starts a fresh private document for a new fragment even when already inside MCP', async () => {
    let guard
    vi.stubGlobal('useRouter', () => ({ beforeEach: callback => { guard = callback } }))
    window.location.replace = vi.fn()
    const { default: plugin } = await import('../../plugins/00.mcp-privacy.client.js')
    plugin.setup()
    expect(guard({ path: '/settings/mcp', fullPath: '/settings/mcp', hash: '' })).toBeUndefined()
    const fullPath = '/settings/mcp/consent?request_id=new#handoff=artificial'
    expect(guard({ path: '/settings/mcp/consent', fullPath, hash: '#handoff=artificial' })).toBe(false)
    const target = new URL(window.location.replace.mock.calls[0][0], window.location.origin)
    expect(target.pathname).toBe('/settings/mcp/consent')
    expect(target.searchParams.get('request_id')).toBe('new')
    expect(target.searchParams.has('_mcp_document')).toBe(true)
    expect(target.hash).toBe('#handoff=artificial')
  })

  it.each([
    () => import('../../plugins/gtm.client.js'),
    () => import('../../plugins/journey.client.js'),
    () => import('../../plugins/audit-tracker.client.js'),
    () => import('../../plugins/meta-pixel-pageview.client.js'),
    () => import('../../plugins/attribution.client.js'),
    () => import('../../plugins/crisp.client.js'),
    () => import('../../plugins/tidio.client.js'),
  ])('does not initialize a telemetry or third-party plugin in the private document', async load => {
    const { default: plugin } = await load()
    expect(() => plugin({})).not.toThrow()
    expect(useRuntimeConfig).not.toHaveBeenCalled()
  })
})
