import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  __resetPaddleCheckoutForTests,
  createPaddleCheckout,
  DISCOUNTED_CHECKOUT_SETTINGS,
  FORMY_CHECKOUT_SETTINGS,
  mapPaddleCheckoutEvent,
} from '../../composables/usePaddleCheckout'
import { ref } from 'vue'
import { useCheckoutRoute } from '../../composables/components/paddle/useCheckoutRoute'

beforeEach(() => {
  __resetPaddleCheckoutForTests()
})

describe('Formy Paddle checkout contract', () => {
  it('uses a one-page inline checkout inside the Hebrew payment page', () => {
    expect(FORMY_CHECKOUT_SETTINGS).toEqual({
      displayMode: 'inline',
      frameInitialHeight: '760',
      frameStyle: 'width:100%;min-width:312px;background-color:transparent;border:none;',
      frameTarget: 'paddle-checkout-container',
      locale: 'en',
      theme: 'light',
      variant: 'one-page',
    })
  })

  it('builds a checkout route without trial or billing PII query parameters', () => {
    const route = useCheckoutRoute(
      ref('basic'),
      ref(true),
      ref('pricing_page'),
      ref('pricing_page_cta'),
    )

    expect(route.value).toEqual({
      name: 'redirect-checkout',
      query: {
        plan: 'basic',
        yearly: 'true',
        source_surface: 'pricing_page',
        gate: 'pricing_page_cta',
      },
    })
    expect(route.value.query).not.toHaveProperty('trial_duration')
    expect(route.value.query).not.toHaveProperty('name')
    expect(route.value.query).not.toHaveProperty('email')
    expect(route.value.query).not.toHaveProperty('currency')
  })

  it('maps loaded evidence without retaining customer, money or payment objects', () => {
    const mapped = mapPaddleCheckoutEvent({
      name: 'checkout.loaded',
      data: {
        id: 'che_test',
        transaction_id: 'txn_test',
        currency_code: 'ils',
        customer: { address: { country_code: 'il' }, email: 'private@example.com' },
        payment: { method_details: { type: 'card' }, card: { last4: '4242' } },
        custom_data: {
          plan_family: 'basic',
          plan: 'monthly',
          source_surface: 'pricing_page',
          gate: 'pricing_page_cta',
        },
      },
    })

    expect(mapped).toEqual({
      eventName: 'checkout.opened',
      metadata: expect.objectContaining({
        provider: 'paddle',
        plan_family: 'basic',
        billing_interval: 'monthly',
        source_surface: 'pricing_page',
        gate: 'pricing_page_cta',
      }),
    })
    expect(mapped.metadata).not.toHaveProperty('customer')
    expect(mapped.metadata).not.toHaveProperty('payment')
    expect(JSON.stringify(mapped)).not.toContain('private@example.com')
    expect(JSON.stringify(mapped)).not.toContain('4242')
  })

  it('ignores unrelated Paddle events', () => {
    expect(mapPaddleCheckoutEvent({ name: 'checkout.discount.applied' })).toBeNull()
  })

  it('attributes resumed events to recovery instead of the original acquisition source', () => {
    const mapped = mapPaddleCheckoutEvent({
      name: 'checkout.payment.error',
      data: {
        transaction_id: 'txn_existing',
        error: { code: 'authentication_failed' },
        custom_data: {
          source_surface: 'pricing_page',
          gate: 'pricing_page_cta',
          plan_family: 'basic',
          plan: 'monthly',
        },
      },
    }, {
      sourceSurface: 'checkout_recovery',
      gate: 'paddle_recovery_email',
      transactionId: `txn_${'a'.repeat(26)}`,
    })

    expect(mapped).toEqual({
      eventName: 'checkout.failed',
      metadata: expect.objectContaining({
        source_surface: 'checkout_recovery',
        gate: 'paddle_recovery_email',
        plan_family: 'basic',
        billing_interval: 'monthly',
        stage: 'payment',
        reason: 'payment_failed',
      }),
    })
  })

  it('opens one web-origin checkout for rapid duplicate calls', async () => {
    const paddle = {
      Environment: { set: vi.fn() },
      Initialize: vi.fn(),
      Checkout: { open: vi.fn() },
    }
    const amplitude = { logEvent: vi.fn() }
    const checkout = createPaddleCheckout({
      amplitude,
      paddleLoader: () => Promise.resolve(paddle),
    })
    const request = {
      config: { client_side_token: 'live_test', environment: 'production' },
      bootstrap: {
        price_id: 'pri_test',
        customer_id: 'ctm_test',
        custom_data: {
          app: 'formy',
          plan_family: 'basic',
          plan: 'monthly',
          source_surface: 'pricing_page',
          gate: 'pricing_page_cta',
          checkout_variant: 'one-page',
        },
      },
      successUrl: 'https://formy.co.il/subscriptions/success',
    }

    await Promise.all([checkout.openCheckout(request), checkout.openCheckout(request)])

    expect(paddle.Initialize).toHaveBeenCalledOnce()
    expect(paddle.Checkout.open).toHaveBeenCalledOnce()
    expect(paddle.Checkout.open).toHaveBeenCalledWith(expect.objectContaining({
      items: [{ priceId: 'pri_test', quantity: 1 }],
      customer: { id: 'ctm_test' },
      customData: request.bootstrap.custom_data,
      settings: expect.objectContaining({
        displayMode: 'inline',
        frameTarget: 'paddle-checkout-container',
        variant: 'one-page',
        locale: 'en',
      }),
    }))
    expect(paddle.Checkout.open.mock.calls[0][0]).not.toHaveProperty('transactionId')
  })

  it('resumes an existing transaction without creating checkout items', async () => {
    const paddle = {
      Environment: { set: vi.fn() },
      Initialize: vi.fn(),
      Checkout: { open: vi.fn() },
    }
    const amplitude = { logEvent: vi.fn() }
    const checkout = createPaddleCheckout({
      amplitude,
      paddleLoader: () => Promise.resolve(paddle),
    })

    await checkout.openCheckout({
      config: { client_side_token: 'live_test', environment: 'production' },
      transactionId: `txn_${'a'.repeat(26)}`,
      successUrl: 'https://formy.co.il/subscriptions/success',
      context: {
        sourceSurface: 'checkout_recovery',
        gate: 'paddle_recovery_email',
      },
    })

    expect(paddle.Checkout.open).toHaveBeenCalledWith(expect.objectContaining({
      transactionId: `txn_${'a'.repeat(26)}`,
      settings: expect.objectContaining({
        displayMode: 'inline',
        frameTarget: 'paddle-checkout-container',
        variant: 'one-page',
        locale: 'en',
      }),
    }))
    const options = paddle.Checkout.open.mock.calls[0][0]
    expect(options).not.toHaveProperty('items')
    expect(options).not.toHaveProperty('customer')
    expect(amplitude.logEvent).not.toHaveBeenCalledWith('checkout_opened', expect.anything())
    paddle.Initialize.mock.calls[0][0].eventCallback({
      name: 'checkout.loaded',
      data: { transaction_id: `txn_${'a'.repeat(26)}` },
    })
    expect(amplitude.logEvent).toHaveBeenCalledWith('checkout.opened', expect.objectContaining({
      source_surface: 'checkout_recovery',
      gate: 'paddle_recovery_email',
      transaction_id: `txn_${'a'.repeat(26)}`,
    }))
  })

  it('keeps checkout behavior working when analytics throws', async () => {
    const paddle = {
      Environment: { set: vi.fn() },
      Initialize: vi.fn(),
      Checkout: { open: vi.fn() },
    }
    const checkout = createPaddleCheckout({
      amplitude: { logEvent: vi.fn(() => { throw new Error('analytics unavailable') }) },
      paddleLoader: () => Promise.resolve(paddle),
    })
    const eventHandler = vi.fn()
    checkout.setEventHandler(eventHandler)
    const request = {
      config: { client_side_token: 'live_test', environment: 'production' },
      bootstrap: {
        price_id: 'pri_test',
        customer_id: 'ctm_test',
        custom_data: { app: 'formy', plan_family: 'basic', plan: 'monthly' },
      },
      successUrl: 'https://formy.co.il/subscriptions/success',
    }

    await expect(checkout.openCheckout(request)).resolves.toBe(true)
    const eventCallback = paddle.Initialize.mock.calls[0][0].eventCallback
    expect(() => eventCallback({ name: 'checkout.closed' })).not.toThrow()
    expect(eventHandler).toHaveBeenCalledWith({ name: 'checkout.closed' })
    await expect(checkout.openCheckout(request)).resolves.toBe(true)
    expect(paddle.Checkout.open).toHaveBeenCalledTimes(2)
  })

  it('counts an open only on loaded and never turns SDK completion into payment or closure', async () => {
    const paddle = { Initialize: vi.fn(), Checkout: { open: vi.fn() } }
    const amplitude = { logEvent: vi.fn() }
    const checkout = createPaddleCheckout({ amplitude, paddleLoader: () => Promise.resolve(paddle) })
    await checkout.openCheckout({
      config: { client_side_token: 'live_test' }, transactionId: `txn_${'a'.repeat(26)}`,
      successUrl: '/subscriptions/success',
    })
    expect(amplitude.logEvent.mock.calls.map(([event]) => event)).toEqual(['checkout.open_requested'])
    const callback = paddle.Initialize.mock.calls[0][0].eventCallback
    callback({ name: 'checkout.loaded' })
    callback({ name: 'checkout.loaded' })
    callback({ name: 'checkout.completed' })
    callback({ name: 'checkout.completed' })
    callback({ name: 'checkout.closed' })
    expect(amplitude.logEvent.mock.calls.map(([event]) => event)).toEqual([
      'checkout.open_requested', 'checkout.opened', 'checkout.completion_reported',
    ])
  })

  it('does not open or record completion after an interrupted SDK download', async () => {
    const paddle = { Initialize: vi.fn(), Checkout: { open: vi.fn() } }
    let resolve: (paddle: unknown) => void = () => {}
    const amplitude = { logEvent: vi.fn() }
    const checkout = createPaddleCheckout({
      amplitude, paddleLoader: () => new Promise(done => { resolve = done }),
    })
    const pending = checkout.openCheckout({
      config: { client_side_token: 'live_test' }, transactionId: `txn_${'a'.repeat(26)}`,
      successUrl: '/subscriptions/success',
    })
    checkout.releaseCheckout()
    resolve(paddle)
    await expect(pending).resolves.toBe(false)
    expect(paddle.Checkout.open).not.toHaveBeenCalled()
    expect(amplitude.logEvent.mock.calls.map(([event]) => event)).toEqual(['checkout.open_requested'])
  })

  it('treats cancellation as an observed close and ignores callbacks for another transaction', async () => {
    const paddle = { Initialize: vi.fn(), Checkout: { open: vi.fn() } }
    const amplitude = { logEvent: vi.fn() }
    const checkout = createPaddleCheckout({ amplitude, paddleLoader: () => Promise.resolve(paddle) })
    await checkout.openCheckout({
      config: { client_side_token: 'live_test' }, transactionId: `txn_${'a'.repeat(26)}`,
    })
    const callback = paddle.Initialize.mock.calls[0][0].eventCallback
    callback({ name: 'checkout.completed', data: { transaction_id: `txn_${'b'.repeat(26)}` } })
    callback({ name: 'checkout.loaded', data: { transaction_id: `txn_${'a'.repeat(26)}` } })
    callback({ name: 'checkout.closed' })
    callback({ name: 'checkout.closed' })
    expect(amplitude.logEvent.mock.calls.map(([event]) => event)).toEqual([
      'checkout.open_requested', 'checkout.opened', 'checkout.closed',
    ])
  })

  it('records one safe failure when the SDK cannot load and permits a new retry', async () => {
    const amplitude = { logEvent: vi.fn() }
    const checkout = createPaddleCheckout({
      amplitude, paddleLoader: () => Promise.reject(new Error('PRIVATE provider details')),
    })
    const request = { config: { client_side_token: 'live_test' }, transactionId: `txn_${'a'.repeat(26)}` }
    await expect(checkout.openCheckout(request)).rejects.toThrow('PRIVATE')
    await expect(checkout.openCheckout(request)).rejects.toThrow('PRIVATE')
    expect(amplitude.logEvent.mock.calls.map(([event]) => event)).toEqual([
      'checkout.open_requested', 'checkout.failed', 'checkout.open_requested', 'checkout.failed',
    ])
    expect(JSON.stringify(amplitude.logEvent.mock.calls)).not.toContain('PRIVATE')
    expect(amplitude.logEvent.mock.calls[0][1].attempt_id).not.toBe(amplitude.logEvent.mock.calls[2][1].attempt_id)
  })
})

describe('the approved nonprofit / student checkout', () => {
  const discountedTxn = `txn_${'d'.repeat(26)}`
  const discountedBootstrap = {
    price_id: 'pri_test_lite_monthly_trial',
    customer_id: 'ctm_test',
    transaction_id: discountedTxn,
    discount: { percent: 50, kind: 'nonprofit' },
    custom_data: {
      app: 'formy',
      plan_family: 'lite',
      plan: 'monthly',
      source_surface: 'email',
      gate: 'discount_approved_email',
      eligibility_discount: 'nonprofit',
    },
  }

  function paddleStub() {
    return { Environment: { set: vi.fn() }, Initialize: vi.fn(), Checkout: { open: vi.fn() } }
  }

  it('opens the transaction the server created, never items with a discount id', async () => {
    const paddle = paddleStub()
    const amplitude = { logEvent: vi.fn() }
    const checkout = createPaddleCheckout({ amplitude, paddleLoader: () => Promise.resolve(paddle) })

    await checkout.openCheckout({
      config: { client_side_token: 'live_test' },
      bootstrap: discountedBootstrap,
      successUrl: 'https://formy.co.il/subscriptions/success',
    })

    const options = paddle.Checkout.open.mock.calls[0][0]
    expect(options.transactionId).toBe(discountedTxn)
    expect(options).not.toHaveProperty('items')
    expect(options).not.toHaveProperty('discountId')
    expect(options).not.toHaveProperty('discountCode')
    expect(options).not.toHaveProperty('customData')
    // The buyer cannot remove the discount or swap it for a code.
    expect(options.settings).toMatchObject({
      ...FORMY_CHECKOUT_SETTINGS,
      allowDiscountRemoval: false,
      showAddDiscounts: false,
      successUrl: 'https://formy.co.il/subscriptions/success',
    })
    expect(DISCOUNTED_CHECKOUT_SETTINGS).toEqual({ allowDiscountRemoval: false, showAddDiscounts: false })
    expect(amplitude.logEvent.mock.calls[0][1].transaction_id).toBe(discountedTxn)
  })

  it('leaves a list-price checkout exactly as it was', async () => {
    const paddle = paddleStub()
    const checkout = createPaddleCheckout({ amplitude: { logEvent: vi.fn() }, paddleLoader: () => Promise.resolve(paddle) })

    await checkout.openCheckout({
      config: { client_side_token: 'live_test' },
      bootstrap: { price_id: 'pri_test', customer_id: 'ctm_test', custom_data: { app: 'formy' }, transaction_id: null, discount: null },
      successUrl: 'https://formy.co.il/subscriptions/success',
    })

    const options = paddle.Checkout.open.mock.calls[0][0]
    expect(options).not.toHaveProperty('transactionId')
    expect(options.items).toEqual([{ priceId: 'pri_test', quantity: 1 }])
    expect(options.settings).not.toHaveProperty('allowDiscountRemoval')
    expect(options.settings).not.toHaveProperty('showAddDiscounts')
  })

  it('ignores events from any other transaction', async () => {
    const paddle = paddleStub()
    const amplitude = { logEvent: vi.fn() }
    const checkout = createPaddleCheckout({ amplitude, paddleLoader: () => Promise.resolve(paddle) })
    await checkout.openCheckout({ config: { client_side_token: 'live_test' }, bootstrap: discountedBootstrap })

    const callback = paddle.Initialize.mock.calls[0][0].eventCallback
    callback({ name: 'checkout.loaded', data: { transaction_id: `txn_${'e'.repeat(26)}` } })
    callback({ name: 'checkout.loaded', data: { transaction_id: discountedTxn } })

    expect(amplitude.logEvent.mock.calls.map(([event]) => event)).toEqual(['checkout.open_requested', 'checkout.opened'])
  })
})
