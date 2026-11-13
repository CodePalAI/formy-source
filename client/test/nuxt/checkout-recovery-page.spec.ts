// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'

const transactionId = `txn_${'a'.repeat(26)}`
const {
  alertSuccess,
  getCheckoutRecoveryBootstrap,
  openCheckout,
  paddleEventHandler,
  releaseCheckout,
  routeQuery,
  routerReplace,
} = vi.hoisted(() => ({
  alertSuccess: vi.fn(),
  getCheckoutRecoveryBootstrap: vi.fn(),
  openCheckout: vi.fn(() => Promise.resolve(true)),
  paddleEventHandler: { current: null as null | ((event: { name: string }) => void) },
  releaseCheckout: vi.fn(),
  routeQuery: {} as Record<string, string>,
  routerReplace: vi.fn(),
}))

vi.mock('~/api/billing', () => ({
  billingApi: {
    getCheckoutRecoveryBootstrap,
    getCheckoutBootstrap: vi.fn(),
  },
}))

mockNuxtImport('useRoute', () => () => ({ query: routeQuery }))
// `resolve` serves NuxtLink, which builds a new-tab link's href itself.
mockNuxtImport('useRouter', () => () => ({
  replace: routerReplace,
  push: vi.fn(),
  resolve: (to: { name?: string }) => ({ href: `/${to?.name ?? ''}` }),
}))
mockNuxtImport('useRuntimeConfig', () => () => ({
  public: { appUrl: 'https://formy.co.il' },
}))
mockNuxtImport('useAlert', () => () => ({ success: alertSuccess }))
mockNuxtImport('usePaddleCheckout', () => () => ({
    openCheckout,
    releaseCheckout,
    setEventHandler: (handler: (event: { name: string }) => void) => {
      paddleEventHandler.current = handler
    },
}))

// @ts-expect-error Vue SFC imports are transformed by the Nuxt Vitest project.
import CheckoutPage from '../../pages/redirect/checkout.vue'

function mountCheckoutPage() {
  return mount(CheckoutPage, {
    global: {
      stubs: {
        Loader: { template: '<span data-testid="loader" />' },
        Icon: { props: ['name'], template: '<span data-testid="icon" :data-name="name" />' },
        RouterLink: { template: '<a href="#"><slot /></a>' },
        UButton: {
          props: ['label', 'to', 'color', 'variant'],
          template: '<button :data-label="label">{{ label }}</button>',
        },
      },
    },
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  paddleEventHandler.current = null
  for (const key of Object.keys(routeQuery)) delete routeQuery[key]
  routeQuery._ptxn = transactionId
  openCheckout.mockResolvedValue(true)
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('/redirect/checkout recovery', () => {
  it('opens an authorized purchase recovery and enters subscription activation', async () => {
    getCheckoutRecoveryBootstrap.mockResolvedValue({
      client_side_token: 'live_public_token',
      environment: 'production',
      transaction_id: transactionId,
      flow: 'new_subscription_recovery',
      plan_family: 'basic',
      plan: 'yearly',
    })

    const wrapper = mountCheckoutPage()
    await flushPromises()

    expect(getCheckoutRecoveryBootstrap).toHaveBeenCalledWith(transactionId)
    expect(openCheckout).toHaveBeenCalledWith(expect.objectContaining({
      transactionId,
      successUrl: 'https://formy.co.il/subscriptions/success',
      context: expect.objectContaining({
        planFamily: 'basic',
        plan: 'yearly',
      }),
    }))
    expect(wrapper.find('.paddle-checkout-container').exists()).toBe(true)
    expect(wrapper.text()).toContain('מסלול Basic · חיוב שנתי')

    paddleEventHandler.current?.({ name: 'checkout.completed' })
    expect(routerReplace).toHaveBeenCalledWith({ name: 'subscriptions-success' })
    expect(alertSuccess).not.toHaveBeenCalled()

    wrapper.unmount()
    expect(releaseCheckout).toHaveBeenCalled()
  })

  it('opens owned payment maintenance without entering subscription activation', async () => {
    getCheckoutRecoveryBootstrap.mockResolvedValue({
      client_side_token: 'live_public_token',
      environment: 'production',
      transaction_id: transactionId,
      flow: 'payment_method_update',
      plan_family: null,
      plan: null,
    })

    const wrapper = mountCheckoutPage()
    await flushPromises()

    expect(openCheckout).toHaveBeenCalledWith(expect.objectContaining({
      transactionId,
      successUrl: 'https://formy.co.il/home',
      context: expect.objectContaining({
        planFamily: null,
        plan: null,
      }),
    }))
    expect(wrapper.text()).toContain('עדכון אמצעי התשלום')

    paddleEventHandler.current?.({ name: 'checkout.completed' })
    expect(alertSuccess).toHaveBeenCalledWith('אמצעי התשלום עודכן בהצלחה.')
    expect(routerReplace).toHaveBeenCalledWith({ name: 'home' })
    expect(routerReplace).not.toHaveBeenCalledWith({ name: 'subscriptions-success' })

    wrapper.unmount()
  })

  it('never opens Paddle when the server rejects the transaction', async () => {
    const error = new Error('Checkout transaction rejected')
    getCheckoutRecoveryBootstrap.mockRejectedValue(error)
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})

    const wrapper = mountCheckoutPage()
    await flushPromises()

    expect(openCheckout).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('לא הצלחנו לפתוח את עמוד התשלום')
    expect(routerReplace).not.toHaveBeenCalled()
    expect(consoleError).toHaveBeenCalledWith(error)

    wrapper.unmount()
  })
})
