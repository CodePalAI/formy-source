import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, reactive } from 'vue'

// The production bug this guards: ~20 `logEvent` call sites pointed at
// Amplitude, which production does not configure, so the activation funnel was
// never recorded. Events now mirror to PostHog — including the ones fired
// before `posthog.init()` resolves, which must be buffered rather than lost.

const capture = vi.fn()

// Stands in for the initialised `posthog-js` singleton that
// `components/vendor/PostHog.vue` hands over. The sink deliberately does NOT
// import the SDK itself (see the bundle-weight test at the bottom of this
// file), so the client always arrives by injection.
const posthogStub = { capture: (...a: unknown[]) => capture(...a) }
const tokenFor = (id: number) => `header.${Buffer.from(JSON.stringify({ sub: id })).toString('base64url')}.signature`
const state = reactive({
  consent: true,
  token: tokenFor(101) as string | null,
  user: { id: 101 } as null | { id: number; admin?: boolean; moderator?: boolean; template_editor?: boolean; is_blocked?: boolean },
  impersonating: false,
  iframe: false,
})
let resetSink: (() => void) | undefined

const loadModule = async () => {
  vi.resetModules()
  const module = await import('../../composables/useProductAnalytics.js')
  resetSink = module.resetProductAnalytics
  return module
}

describe('product analytics sink', () => {
  beforeEach(() => {
    Object.assign(state, { consent: true, token: tokenFor(101), user: { id: 101 }, impersonating: false, iframe: false })
    vi.stubGlobal('tryUseNuxtApp', () => ({ runWithContext: (fn: () => unknown) => fn() }))
    vi.stubGlobal('useCookieConsent', () => ({ analyticsAllowed: computed(() => state.consent) }))
    vi.stubGlobal('useCurrentActor', () => ({
      providerName: 'auth',
      token: computed(() => state.token),
      user: computed(() => state.user),
      isAuthenticated: computed(() => Boolean(state.token)),
      isLocalActorMode: computed(() => false),
    }))
    vi.stubGlobal('useAuthStore', () => ({ get isImpersonating() { return state.impersonating } }))
    vi.stubGlobal('useIsIframe', () => state.iframe)
    vi.stubGlobal('useRuntimeConfig', () => ({ public: { env: 'production', amplitudeCode: null } }))
    capture.mockClear()
    capture.mockImplementation(() => undefined)
  })

  afterEach(() => {
    resetSink?.()
    vi.unstubAllGlobals()
  })

  it('buffers events fired before PostHog is ready, then flushes them in order', async () => {
    const { captureProductEvent, markProductAnalyticsReady } = await loadModule()

    expect(captureProductEvent('form_created', { form_id: 1 })).toBe(false)
    expect(captureProductEvent('form_published', { form_id: 1 })).toBe(false)
    expect(capture).not.toHaveBeenCalled()

    markProductAnalyticsReady(posthogStub)

    expect(capture.mock.calls).toEqual([
      ['form_created', { form_id: 1 }],
      ['form_published', { form_id: 1 }],
    ])
  })

  it('sends straight through once ready', async () => {
    const { captureProductEvent, markProductAnalyticsReady } = await loadModule()
    markProductAnalyticsReady(posthogStub)

    expect(captureProductEvent('subscribed', { tier: 'lite' })).toBe(true)
    expect(capture).toHaveBeenCalledWith('subscribed', { tier: 'lite' })
  })

  it('passes undefined rather than null when an event carries no properties', async () => {
    const { captureProductEvent, markProductAnalyticsReady } = await loadModule()
    markProductAnalyticsReady(posthogStub)

    captureProductEvent('app_sidebar_upgrade_click')

    expect(capture).toHaveBeenCalledWith('app_sidebar_upgrade_click', undefined)
  })

  it('flushes only once, so a second ready call cannot duplicate events', async () => {
    const { captureProductEvent, markProductAnalyticsReady } = await loadModule()

    captureProductEvent('form_created', null)
    markProductAnalyticsReady(posthogStub)
    markProductAnalyticsReady(posthogStub)

    expect(capture).toHaveBeenCalledTimes(1)
  })

  it('caps the buffer so a deploy that never initialises PostHog cannot grow it without bound', async () => {
    const { captureProductEvent, markProductAnalyticsReady } = await loadModule()

    for (let i = 0; i < 60; i++) captureProductEvent('evt', { i })
    markProductAnalyticsReady(posthogStub)

    expect(capture).toHaveBeenCalledTimes(50)
    // Oldest dropped first: the surviving window ends at the newest event.
    expect(capture.mock.calls[0]).toEqual(['evt', { i: 10 }])
    expect(capture.mock.calls[49]).toEqual(['evt', { i: 59 }])
  })

  it('drops buffered events when consent is withdrawn before any flush', async () => {
    const { captureProductEvent, markProductAnalyticsReady, resetProductAnalytics } = await loadModule()

    captureProductEvent('form_created', null)
    resetProductAnalytics()
    markProductAnalyticsReady(posthogStub)

    expect(capture).not.toHaveBeenCalled()
  })

  it('ignores an empty event name', async () => {
    const { captureProductEvent, markProductAnalyticsReady } = await loadModule()
    markProductAnalyticsReady(posthogStub)

    expect(captureProductEvent('')).toBe(false)
    expect(capture).not.toHaveBeenCalled()
  })

  it('never lets a vendor error escape into the calling flow', async () => {
    const { captureProductEvent, markProductAnalyticsReady } = await loadModule()
    markProductAnalyticsReady(posthogStub)
    capture.mockImplementation(() => { throw new Error('posthog exploded') })
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined)

    expect(captureProductEvent('form_published', { form_id: 7 })).toBe(false)

    spy.mockRestore()
  })

  it('keeps buffering when handed no client, rather than dropping events', async () => {
    const { captureProductEvent, markProductAnalyticsReady } = await loadModule()
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined)

    captureProductEvent('form_created', null)
    markProductAnalyticsReady(undefined)
    expect(capture).not.toHaveBeenCalled()

    // Still buffered — a later, well-formed handover must flush it.
    markProductAnalyticsReady(posthogStub)
    expect(capture).toHaveBeenCalledWith('form_created', undefined)

    spy.mockRestore()
  })

  it('does not retain events created while consent is refused for a later grant', async () => {
    const { captureProductEvent, markProductAnalyticsReady } = await loadModule()
    state.consent = false
    captureProductEvent('refused_event')
    state.consent = true
    markProductAnalyticsReady(posthogStub)
    expect(capture).not.toHaveBeenCalled()
  })

  it('rechecks consent at capture time without waiting for a component watcher', async () => {
    const { captureProductEvent, markProductAnalyticsReady } = await loadModule()
    markProductAnalyticsReady(posthogStub)
    state.consent = false
    expect(captureProductEvent('refused_event')).toBe(false)
    expect(capture).not.toHaveBeenCalled()
  })

  it('drops a pre-init queue across consent revoke and regrant with no event during refusal', async () => {
    const { captureProductEvent, markProductAnalyticsReady } = await loadModule()
    captureProductEvent('old_consent_epoch')
    state.consent = false
    state.consent = true
    markProductAnalyticsReady(posthogStub)
    expect(capture).not.toHaveBeenCalled()
  })

  it('drops an old actor queue even if the same account returns before SDK readiness', async () => {
    const { captureProductEvent, markProductAnalyticsReady } = await loadModule()
    captureProductEvent('prior_account_event')
    state.token = null
    state.user = null
    state.token = tokenFor(101)
    state.user = { id: 101 }
    markProductAnalyticsReady(posthogStub)
    expect(capture).not.toHaveBeenCalled()
  })

  it('holds authenticated hydration and token/user mismatches without treating them as guests', async () => {
    const { captureProductEvent, markProductAnalyticsReady } = await loadModule()
    state.user = null
    captureProductEvent('unknown_actor')
    state.user = { id: 202 }
    captureProductEvent('mismatched_actor')
    state.token = tokenFor(202)
    markProductAnalyticsReady(posthogStub)
    expect(capture).not.toHaveBeenCalled()
  })

  it.each(['admin', 'moderator', 'template_editor', 'is_blocked'] as const)('invalidates independently on the %s flag', async (flag) => {
    const { captureProductEvent, markProductAnalyticsReady } = await loadModule()
    captureProductEvent('before_exclusion')
    state.user = { id: 101, [flag]: true }
    captureProductEvent('excluded')
    state.user = { id: 101 }
    markProductAnalyticsReady(posthogStub)
    expect(capture).not.toHaveBeenCalled()
  })

  it('invalidates impersonation flips even when the account ID does not change', async () => {
    const { captureProductEvent, markProductAnalyticsReady } = await loadModule()
    captureProductEvent('before_impersonation')
    state.impersonating = true
    captureProductEvent('during_impersonation')
    state.impersonating = false
    markProductAnalyticsReady(posthogStub)
    expect(capture).not.toHaveBeenCalled()
  })

  it('stops a flush immediately when consent changes during the first vendor call', async () => {
    const { captureProductEvent, markProductAnalyticsReady } = await loadModule()
    captureProductEvent('first')
    captureProductEvent('must_drop')
    capture.mockImplementationOnce(() => { state.consent = false })
    markProductAnalyticsReady(posthogStub)
    expect(capture.mock.calls).toEqual([['first', undefined]])
  })

  it('does not send a new actor event using the previously ready SDK identity', async () => {
    const { captureProductEvent, markProductAnalyticsReady } = await loadModule()
    markProductAnalyticsReady(posthogStub)
    state.token = tokenFor(202)
    state.user = { id: 202 }
    expect(captureProductEvent('new_actor')).toBe(false)
    expect(capture).not.toHaveBeenCalled()
    markProductAnalyticsReady(posthogStub)
    expect(capture).toHaveBeenCalledWith('new_actor', undefined)
  })

  it('rejects a stale asynchronous readiness epoch', async () => {
    const analytics = await loadModule()
    const oldEpoch = analytics.useProductAnalyticsContext().value.epoch
    state.token = tokenFor(202)
    state.user = { id: 202 }
    analytics.captureProductEvent('current_actor')
    analytics.markProductAnalyticsReady(posthogStub, oldEpoch)
    expect(capture).not.toHaveBeenCalled()
  })

  it('preserves useAmplitude and the checkout-evidence event name and property contract', async () => {
    const { markProductAnalyticsReady } = await loadModule()
    const { useAmplitude } = await import('../../composables/useAmplitude.js')
    markProductAnalyticsReady(posthogStub)
    const properties = {
      checkout_contract: 'checkout-evidence-v1',
      attempt_id: '12345678-1234-4123-8123-123456789012',
      provider: 'paddle',
      flow: 'new_subscription',
      source_surface: 'pricing_page',
    }
    useAmplitude().logEvent('checkout.open_requested', properties)
    expect(capture).toHaveBeenCalledWith('checkout.open_requested', properties)
  })

  it('dispatches to the independent GA4 allowlist once, not again when PostHog flushes', async () => {
    const { captureProductEvent, markProductAnalyticsReady } = await loadModule()
    const { setGoogleAnalyticsSink } = await import('../../composables/useGoogleAnalytics.js')
    const google = vi.fn()
    setGoogleAnalyticsSink(google)
    captureProductEvent('form_published', { fields_count: 3 })
    markProductAnalyticsReady(posthogStub)
    expect(google).toHaveBeenCalledTimes(1)
    expect(google).toHaveBeenCalledWith('form_published', { fields_count: 3 })
    state.consent = false
    captureProductEvent('register', { source: 'google' })
    expect(google).toHaveBeenCalledTimes(1)
    setGoogleAnalyticsSink(null)
  })
})

// Bundle-weight regression guard.
//
// `useAmplitude` imports this module, and `useAmplitude` is reached from
// eagerly-rendered surfaces (LoginForm, the dashboard shell …). A top-level
// `import posthog from 'posthog-js'` here therefore hoists the entire ~200 KB
// SDK into the shared Nuxt entry chunk that EVERY page — marketing home page
// and /login included — must download and parse before first render, which
// silently defeats the `<LazyVendorPostHog :hydrate-on-idle="3000">` in
// app.vue. The client must keep arriving by injection from PostHog.vue.
describe('product analytics bundle weight', () => {
  it('does not statically import posthog-js into the shared entry chunk', () => {
    const source = readFileSync(
      fileURLToPath(new URL('../../composables/useProductAnalytics.js', import.meta.url)),
      'utf8',
    )
    const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

    expect(code).not.toMatch(/^\s*import\s[^\n]*['"]posthog-js['"]/m)
    expect(code).not.toMatch(/require\(\s*['"]posthog-js['"]\s*\)/)
  })
})
