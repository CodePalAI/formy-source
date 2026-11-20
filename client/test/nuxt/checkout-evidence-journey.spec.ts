// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent } from 'vue'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { createPaddleCheckout, __resetPaddleCheckoutForTests } from '../../composables/usePaddleCheckout'
import { useCheckoutEvidence } from '../../composables/useCheckoutEvidence'
import { markProductAnalyticsReady, resetProductAnalytics } from '../../composables/useProductAnalytics'

const { consent, actor, audit, capture, openModal, getCheckoutBootstrap, routeQuery, routerReplace } = vi.hoisted(() => ({
  consent: { value: false },
  actor: {
    user: { value: { id: 7, admin: false } },
    token: { value: `header.${Buffer.from(JSON.stringify({ sub: 7 })).toString('base64url')}.signature` },
    isAuthenticated: { value: true },
    isLocalActorMode: { value: false },
  },
  audit: vi.fn(), capture: vi.fn(), openModal: vi.fn(),
  getCheckoutBootstrap: vi.fn(),
  routeQuery: { plan: 'basic', yearly: 'true' },
  routerReplace: vi.fn(),
}))
mockNuxtImport('useRuntimeConfig', () => () => ({ public: { env: 'production', amplitudeCode: null } }))
mockNuxtImport('useRoute', () => () => ({ query: routeQuery }))
mockNuxtImport('useRouter', () => () => ({ replace: routerReplace }))
mockNuxtImport('useAlert', () => () => ({ success: vi.fn() }))
mockNuxtImport('useMarketingConversions', () => () => ({ track: vi.fn() }))
mockNuxtImport('useCookieConsent', () => () => ({ analyticsAllowed: consent }))
mockNuxtImport('useCurrentActor', () => () => actor)
mockNuxtImport('useIsIframe', () => () => false)
vi.mock('~/lib/audit/track.js', () => ({ trackAuditEvent: audit }))
vi.mock('~/api/billing', () => ({ billingApi: { getCheckoutBootstrap } }))
vi.mock('~/composables/useAppModals', () => ({ useAppModals: () => ({ openSubscriptionModal: openModal }) }))
vi.mock('~/composables/usePricingTiers', () => ({
  usePricingTiers: () => [
    { key: 'free', name: 'Free', isFree: true, ref: 'free', quotas: [], bullets: [] },
    { key: 'basic', name: 'Basic', upgradeIntent: 'basic', ref: 'basic', quotas: [], bullets: [] },
  ],
}))
// @ts-expect-error Vue SFC imports are transformed by the Nuxt test project.
import Tiers from '../../components/pricing/Tiers.vue'
// @ts-expect-error Vue SFC imports are transformed by the Nuxt test project.
import CheckoutPage from '../../pages/redirect/checkout.vue'

beforeEach(() => {
  vi.clearAllMocks()
  consent.value = false
  actor.user.value = { id: 7, admin: false }
  actor.isAuthenticated.value = true
  actor.token.value = `header.${Buffer.from(JSON.stringify({ sub: 7 })).toString('base64url')}.signature`
  resetProductAnalytics()
  __resetPaddleCheckoutForTests()
  getCheckoutBootstrap.mockReset()
})

describe('checkout retry generation boundary with the real SDK loader and evidence', () => {
  let wrapper: VueWrapper | undefined

  afterEach(() => {
    wrapper?.unmount()
    wrapper = undefined
    document.getElementById('paddle-js')?.remove()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  function pendingScript() {
    // The real loader observes this inert script's DOM events; no SDK request
    // or provider code executes in this integration test.
    const script = document.createElement('script')
    script.id = 'paddle-js'
    document.head.appendChild(script)
    return script
  }

  it.each(['loaded', 'bootstrap error', 'sdk error', 'timeout'])('ignores the old SDK rejection while retry bootstrap is pending, then handles current %s', async (outcome) => {
    vi.useFakeTimers()
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const bootstrap = {
      client_side_token: 'synthetic', environment: 'production',
      price_id: 'pri_test', customer_id: 'ctm_test',
    }
    let resolveRetry!: (value: typeof bootstrap) => void
    let rejectRetry!: (error: Error) => void
    getCheckoutBootstrap.mockResolvedValueOnce(bootstrap).mockImplementationOnce(() => new Promise((resolve, reject) => {
      resolveRetry = resolve
      rejectRetry = reject
    }))
    const firstScript = pendingScript()
    wrapper = mount(CheckoutPage, {
      global: { stubs: {
        Loader: true,
        Icon: true,
        NuxtLink: { template: '<a href="#"><slot /></a>' },
        UButton: {
          props: ['label'], emits: ['click'],
          template: '<button type="button" @click="$emit(\'click\')">{{ label }}</button>',
        },
      } },
    })
    await flushPromises()
    const firstAttempt = audit.mock.calls[0][1].properties.attempt_id
    const eventsFor = (id: string) => audit.mock.calls
      .filter(([, payload]) => payload.properties.attempt_id === id)
      .map(([event]) => event)

    await vi.advanceTimersByTimeAsync(20000)
    expect(eventsFor(firstAttempt)).toEqual(['checkout.open_requested', 'checkout.failed'])
    expect(audit).toHaveBeenLastCalledWith('checkout.failed', expect.objectContaining({
      properties: expect.objectContaining({ attempt_id: firstAttempt, stage: 'sdk', reason: 'timeout' }),
    }))
    await wrapper.get('[role="alert"] button').trigger('click')
    expect(getCheckoutBootstrap).toHaveBeenNthCalledWith(2, 'basic', 'yearly', expect.any(Object))
    const retryAttempt = audit.mock.calls.at(-1)![1].properties.attempt_id
    expect(retryAttempt).not.toBe(firstAttempt)
    errors.mockClear()
    firstScript.dispatchEvent(new Event('error'))
    await flushPromises()

    expect(document.getElementById('paddle-js')).toBeNull()
    expect(eventsFor(retryAttempt)).toEqual(['checkout.open_requested'])
    expect(eventsFor(firstAttempt)).toEqual(['checkout.open_requested', 'checkout.failed'])
    expect(errors).not.toHaveBeenCalled()
    expect(wrapper.find('[role="alert"]').exists()).toBe(false)
    expect(wrapper.get('.paddle-checkout-container').attributes('aria-busy')).toBe('true')

    if (outcome === 'bootstrap error') {
      rejectRetry(new Error('Current bootstrap failed'))
      await flushPromises()
    } else {
      const retryScript = pendingScript()
      resolveRetry(bootstrap)
      await flushPromises()
      if (outcome === 'loaded') {
        const paddle = { Initialize: vi.fn(), Checkout: { open: vi.fn() } }
        vi.stubGlobal('Paddle', paddle)
        retryScript.dispatchEvent(new Event('load'))
        await flushPromises()
        expect(paddle.Checkout.open).toHaveBeenCalledOnce()
        paddle.Initialize.mock.calls[0][0].eventCallback({ name: 'checkout.loaded' })
        await vi.advanceTimersByTimeAsync(20000)
      } else if (outcome === 'sdk error') {
        retryScript.dispatchEvent(new Event('error'))
        await flushPromises()
      } else {
        await vi.advanceTimersByTimeAsync(20000)
      }
    }

    expect(eventsFor(retryAttempt)).toEqual([
      'checkout.open_requested', outcome === 'loaded' ? 'checkout.opened' : 'checkout.failed',
    ])
    expect(wrapper.get('.paddle-checkout-container').attributes('aria-busy')).toBe('false')
    expect(wrapper.find('[role="alert"]').exists()).toBe(outcome !== 'loaded')
    if (outcome !== 'loaded') {
      expect(wrapper.get('[role="alert"] button').text()).toBe('לנסות שוב')
      expect(errors).toHaveBeenCalledOnce()
      expect(audit).toHaveBeenLastCalledWith('checkout.failed', expect.objectContaining({
        properties: expect.objectContaining({
          attempt_id: retryAttempt,
          stage: outcome === 'bootstrap error' ? 'bootstrap' : 'sdk',
          reason: outcome === 'bootstrap error' ? 'bootstrap_failed' : outcome === 'sdk error' ? 'load_failed' : 'timeout',
        }),
      }))
    }
    expect(routerReplace).not.toHaveBeenCalled()
    expect(capture).not.toHaveBeenCalled()
  })
})
afterEach(() => { resetProductAnalytics(); vi.restoreAllMocks() })

describe('checkout observation and consent journey', () => {
  it.each([false, true])('retains annual intent and emits no vendor event without consent=%s', async (allowed) => {
    consent.value = allowed
    markProductAnalyticsReady({ capture })
    const wrapper = mount(Tiers, {
      props: { modelValue: true, showBillingToggle: false },
      global: { stubs: { NuxtLink: { props: ['to', 'custom'], template: '<slot href="#" :navigate="() => {}" />' } } },
    })
    await wrapper.find('#tier-free a').trigger('click')
    expect(audit).not.toHaveBeenCalled()
    await wrapper.find('#tier-basic a').trigger('click')
    await flushPromises()
    expect(openModal).toHaveBeenCalledWith(expect.objectContaining({ plan: 'basic', yearly: true }))
    expect(audit).toHaveBeenCalledWith('checkout.plan_selected', expect.objectContaining({
      properties: expect.objectContaining({ plan_family: 'basic', billing_interval: 'yearly' }),
    }))
    expect(capture).toHaveBeenCalledTimes(allowed ? 1 : 0)
    expect(audit.mock.calls.map(([event]) => event)).not.toContain('checkout.opened')
    wrapper.unmount()
  })

  it('uses the existing lazy sink through load, failure, completion and consent withdrawal', async () => {
    consent.value = true
    const paddle = { Initialize: vi.fn(), Checkout: { open: vi.fn() } }
    let checkout: ReturnType<typeof createPaddleCheckout>
    const wrapper = mount(defineComponent({
      setup() {
        const evidence = useCheckoutEvidence()
        checkout = createPaddleCheckout({ amplitude: { logEvent: vi.fn() }, evidence, paddleLoader: () => Promise.resolve(paddle) })
        return () => null
      },
    }))
    await checkout!.openCheckout({
      config: { client_side_token: 'synthetic', environment: 'production' },
      transactionId: `txn_${'a'.repeat(26)}`,
      context: { flow: 'new_subscription_recovery', planFamily: 'basic', plan: 'monthly', sourceSurface: 'checkout_recovery' },
    })
    expect(capture).not.toHaveBeenCalled()
    markProductAnalyticsReady({ capture })
    const callback = paddle.Initialize.mock.calls[0][0].eventCallback
    callback({ name: 'checkout.loaded' })
    callback({ name: 'checkout.loaded' })
    callback({ name: 'checkout.payment.failed', data: { customer: { email: 'PRIVATE' }, error: { message: 'PRIVATE' } } })
    expect(capture.mock.calls.map(([event]) => event)).toEqual([
      'checkout.open_requested', 'checkout.opened', 'checkout.failed',
    ])
    consent.value = false
    resetProductAnalytics()
    callback({ name: 'checkout.completed' })
    markProductAnalyticsReady({ capture })
    expect(capture).toHaveBeenCalledTimes(3)
    expect(audit.mock.calls.map(([event]) => event)).toContain('checkout.completion_reported')
    expect(JSON.stringify(audit.mock.calls)).not.toContain('PRIVATE')
    expect(audit.mock.calls.map(([event]) => event)).not.toContain('payment.completed')
    checkout!.releaseCheckout()
    wrapper.unmount()
  })
})
