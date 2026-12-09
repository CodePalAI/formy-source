// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { computed, reactive, ref, nextTick } from 'vue'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { captureProductEvent, resetProductAnalytics } from '../../composables/useProductAnalytics.js'

type Event = { event: string; properties?: Record<string, unknown> }
type Options = { loaded?: (client: unknown) => void; before_send?: (event: Event) => Event | null; capture_pageview?: boolean }
const vendor = vi.hoisted(() => ({
  calls: [] as string[],
  delivered: [] as Array<{ event: string; actor: string | null }>,
  actor: null as string | null,
  options: {} as Options,
  deferred: false,
  optedOut: false,
  initialCaptured: false,
}))
const sdk = vi.hoisted(() => ({
  __loaded: false,
  init: vi.fn((_key: string, options: Options) => {
    if (sdk.__loaded) return
    sdk.__loaded = true
    vendor.options = options
    vendor.calls.push('init')
    if (!vendor.deferred) sdk.finish()
  }),
  finish() {
    vendor.options.loaded?.(sdk)
    sdk.initialPageview()
  },
  initialPageview() {
    if (!vendor.options.capture_pageview || vendor.initialCaptured || vendor.optedOut) return
    vendor.initialCaptured = true
    sdk.capture('$pageview')
  },
  set_config: vi.fn((options: Options) => { vendor.options = options }),
  get_config: vi.fn((key: keyof Options) => vendor.options[key]),
  has_opted_out_capturing: vi.fn(() => vendor.optedOut),
  get_distinct_id: vi.fn(() => vendor.actor ?? 'synthetic-anonymous'),
  identify: vi.fn((id: string) => {
    vendor.calls.push(`identify:${id}`)
    vendor.actor = id
  }),
  reset: vi.fn(() => { vendor.calls.push('reset'); vendor.actor = null }),
  get_property: vi.fn((key: string) => key === '$user_id' ? vendor.actor : undefined),
  capture: vi.fn((event: string) => {
    if (vendor.optedOut) return
    const payload = { event, properties: { distinct_id: sdk.get_distinct_id() } }
    if (vendor.options.before_send && !vendor.options.before_send(payload)) return
    vendor.calls.push(`capture:${event}`)
    vendor.delivered.push({ event, actor: vendor.actor })
  }),
  opt_in_capturing: vi.fn(() => {
    vendor.optedOut = false
    vendor.calls.push('opt_in')
    sdk.initialPageview()
  }),
  opt_out_capturing: vi.fn(() => { vendor.optedOut = true; vendor.calls.push('opt_out') }),
}))
vi.mock('posthog-js', () => ({ default: sdk }))

const tokenFor = (id: number) => `header.${btoa(JSON.stringify({ sub: id }))}.signature`
const actor = reactive({
  token: tokenFor(101) as string | null,
  user: { id: 101 } as null | { id: number; template_editor?: boolean; is_blocked?: boolean },
  isImpersonating: false,
})
const consent = ref(true)
const iframe = ref(false)
mockNuxtImport('useCurrentActor', () => () => ({
  providerName: 'auth',
  token: computed(() => actor.token),
  user: computed(() => actor.user),
  isAuthenticated: computed(() => Boolean(actor.token)),
  isLocalActorMode: computed(() => false),
}))
mockNuxtImport('useCookieConsent', () => () => ({ analyticsAllowed: consent }))
mockNuxtImport('useIsIframe', () => () => iframe.value)
mockNuxtImport('useRuntimeConfig', () => () => ({
  public: { posthogKey: 'synthetic-no-network', posthogHost: 'https://example.test' },
}))
mockNuxtImport('tryUseNuxtApp', () => () => ({ runWithContext: (fn: () => unknown) => fn() }))

// @ts-expect-error Vue SFC imports are transformed by the Nuxt Vitest project.
import PostHog from '../../components/vendor/PostHog.vue'

let wrapper: VueWrapper | undefined
beforeEach(() => {
  vi.stubGlobal('useAuthStore', () => actor)
  Object.assign(actor, { token: tokenFor(101), user: { id: 101 }, isImpersonating: false })
  consent.value = true
  iframe.value = false
  resetProductAnalytics()
  vendor.calls = []
  vendor.delivered = []
  vendor.actor = null
  vendor.options = {}
  vendor.deferred = false
  vendor.optedOut = false
  vendor.initialCaptured = false
  sdk.__loaded = false
  vi.clearAllMocks()
})
afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  resetProductAnalytics()
})

describe('PostHog consent and actor lifecycle', () => {
  it('identifies before releasing cold buffered product events', () => {
    captureProductEvent('cold_event')
    wrapper = mount(PostHog)
    expect(vendor.delivered.find((event) => event.event === 'cold_event')?.actor).toBe('101')
    expect(vendor.calls.indexOf('identify:101')).toBeLessThan(vendor.calls.indexOf('capture:cold_event'))
  })

  it('resets A before identifying B and capturing synchronously for B', () => {
    wrapper = mount(PostHog)
    vendor.calls = []
    actor.token = tokenFor(202)
    actor.user = { id: 202 }
    captureProductEvent('account_B_event')
    expect(vendor.calls.indexOf('reset')).toBeGreaterThanOrEqual(0)
    expect(vendor.calls.indexOf('reset')).toBeLessThan(vendor.calls.indexOf('identify:202'))
    expect(vendor.delivered.find((event) => event.event === 'account_B_event')?.actor).toBe('202')
  })

  it('drops opted-out events and identifies the current actor before regrant flush', () => {
    wrapper = mount(PostHog)
    consent.value = false
    captureProductEvent('refused_event')
    actor.token = tokenFor(202)
    actor.user = { id: 202 }
    expect(vendor.calls).not.toContain('identify:202')
    consent.value = true
    captureProductEvent('consented_event')
    expect(vendor.delivered.some((event) => event.event === 'refused_event')).toBe(false)
    expect(vendor.delivered.find((event) => event.event === 'consented_event')?.actor).toBe('202')
  })

  it('does not initialize or queue a token-bearing unknown hydration state', () => {
    actor.user = null
    captureProductEvent('unknown_event')
    wrapper = mount(PostHog)
    expect(sdk.init).not.toHaveBeenCalled()
    actor.user = { id: 101 }
    captureProductEvent('known_event')
    expect(sdk.init).toHaveBeenCalledOnce()
    expect(vendor.delivered.some((event) => event.event === 'unknown_event')).toBe(false)
    expect(vendor.delivered.find((event) => event.event === 'known_event')?.actor).toBe('101')
  })

  it.each(['template_editor', 'is_blocked', 'impersonation'])('excludes %s independently and discards pending events', (reason) => {
    vendor.deferred = true
    wrapper = mount(PostHog)
    captureProductEvent('pending_before_exclusion')
    if (reason === 'impersonation') actor.isImpersonating = true
    else actor.user = { id: 101, [reason]: true }
    sdk.finish()
    captureProductEvent('excluded_event')
    expect(vendor.delivered).toEqual([])
    expect(sdk.identify).not.toHaveBeenCalled()
  })

  it('uses the current epoch when the SDK finishes after logout and another login', () => {
    vendor.deferred = true
    wrapper = mount(PostHog)
    captureProductEvent('stale_A_event')
    actor.token = null
    actor.user = null
    actor.token = tokenFor(202)
    actor.user = { id: 202 }
    captureProductEvent('fresh_B_event')
    sdk.finish()
    expect(vendor.delivered.some((event) => event.event === 'stale_A_event')).toBe(false)
    expect(vendor.delivered.find((event) => event.event === 'fresh_B_event')?.actor).toBe('202')
  })

  it('never makes a late SDK callback ready after consent was revoked', () => {
    vendor.deferred = true
    wrapper = mount(PostHog)
    captureProductEvent('pending')
    consent.value = false
    sdk.finish()
    captureProductEvent('refused')
    expect(vendor.delivered).toEqual([])
  })

  it('clears a persisted different SDK account before any cold capture', () => {
    vendor.actor = 'old-account'
    wrapper = mount(PostHog)
    expect(vendor.calls.indexOf('reset')).toBeLessThan(vendor.calls.indexOf('identify:101'))
    expect(vendor.calls.indexOf('reset')).toBeGreaterThanOrEqual(0)
    expect(vendor.delivered.every((event) => event.actor === '101')).toBe(true)
  })

  it('resets a persisted SDK account for a real guest but not the browser audit cookie', () => {
    actor.token = null
    actor.user = null
    vendor.actor = 'old-account'
    document.cookie = 'formy_visitor=synthetic-browser; path=/'
    wrapper = mount(PostHog)
    expect(sdk.reset).toHaveBeenCalled()
    expect(sdk.identify).not.toHaveBeenCalled()
    expect(vendor.delivered.every((event) => event.actor === null)).toBe(true)
    expect(document.cookie).toContain('formy_visitor=synthetic-browser')
  })

  it('guards automatic SDK capture immediately after a consent or actor invalidation', () => {
    wrapper = mount(PostHog)
    consent.value = false
    sdk.capture('automatic_after_refusal')
    expect(vendor.delivered.some((event) => event.event === 'automatic_after_refusal')).toBe(false)
  })

  it('does not restart from a late callback after the component unmounts', async () => {
    vendor.deferred = true
    wrapper = mount(PostHog)
    wrapper.unmount()
    wrapper = undefined
    sdk.finish()
    await nextTick()
    expect(vendor.delivered).toEqual([])
  })

  it('does not initialize inside an iframe', () => {
    iframe.value = true
    wrapper = mount(PostHog)
    expect(sdk.init).not.toHaveBeenCalled()
  })

  it('preserves one initial pageview after cold identity setup', () => {
    wrapper = mount(PostHog)
    expect(vendor.delivered.filter((event) => event.event === '$pageview')).toEqual([{ event: '$pageview', actor: '101' }])
  })

  it('preserves one initial pageview when the SDK had a persisted opt-out but current consent permits capture', () => {
    vendor.optedOut = true
    wrapper = mount(PostHog)
    expect(vendor.delivered.filter((event) => event.event === '$pageview')).toEqual([{ event: '$pageview', actor: '101' }])
  })

  it('does not forward an already-built SDK event with the previous distinct ID', () => {
    wrapper = mount(PostHog)
    const stale = { event: 'stale_automatic', properties: { distinct_id: '101' } }
    actor.token = tokenFor(202)
    actor.user = { id: 202 }
    expect(vendor.options.before_send?.(stale)).toBeNull()
  })

  it('adopts its initialized SDK on remount without reviving an old owner callback', () => {
    wrapper = mount(PostHog)
    const staleLoaded = vendor.options.loaded
    wrapper.unmount()
    actor.token = tokenFor(202)
    actor.user = { id: 202 }
    wrapper = mount(PostHog)
    staleLoaded?.(sdk)
    captureProductEvent('remounted')
    expect(sdk.init).toHaveBeenCalledOnce()
    expect(vendor.delivered.find((event) => event.event === 'remounted')?.actor).toBe('202')
  })

  it('keeps a remount pending until its original SDK initialization really finishes', () => {
    vendor.deferred = true
    wrapper = mount(PostHog)
    wrapper.unmount()
    wrapper = mount(PostHog)
    captureProductEvent('pending_remount')
    expect(vendor.delivered).toEqual([])
    sdk.finish()
    expect(sdk.init).toHaveBeenCalledOnce()
    expect(vendor.delivered.find((event) => event.event === 'pending_remount')?.actor).toBe('101')
  })

  it('does not release events when vendor identification fails', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    sdk.identify.mockImplementationOnce(() => { throw new Error('synthetic identify failure') })
    captureProductEvent('pending_identification')
    wrapper = mount(PostHog)
    expect(vendor.delivered).toEqual([])
    expect(error).toHaveBeenCalled()
    error.mockRestore()
  })

  it('keeps teardown safe and the capture gate closed when SDK opt-out throws', () => {
    wrapper = mount(PostHog)
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    sdk.opt_out_capturing.mockImplementationOnce(() => { throw new Error('synthetic opt-out failure') })
    expect(() => wrapper?.unmount()).not.toThrow()
    wrapper = undefined
    sdk.capture('after_unmount')
    expect(vendor.delivered.some((event) => event.event === 'after_unmount')).toBe(false)
    expect(error).toHaveBeenCalled()
    error.mockRestore()
  })
})
