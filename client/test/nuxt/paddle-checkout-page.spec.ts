// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'

const transactionId = `txn_${'a'.repeat(26)}`
const {
  alertSuccess,
  getCheckoutBootstrap,
  getCheckoutRecoveryBootstrap,
  openCheckout,
  releaseCheckout,
  routeQuery,
  routerPush,
  setEventHandler,
  trackMarketingConversion,
  crispOpenChat,
  evidenceBegin,
  evidenceEmit,
  evidenceUpdate,
} = vi.hoisted(() => ({
  alertSuccess: vi.fn(),
  routeQuery: {} as Record<string, string>,
  routerPush: vi.fn(),
  getCheckoutBootstrap: vi.fn(),
  getCheckoutRecoveryBootstrap: vi.fn(),
  openCheckout: vi.fn(),
  releaseCheckout: vi.fn(),
  setEventHandler: vi.fn(),
  trackMarketingConversion: vi.fn(),
  crispOpenChat: vi.fn(),
  evidenceBegin: vi.fn(),
  evidenceEmit: vi.fn(),
  evidenceUpdate: vi.fn(),
}))

mockNuxtImport('useRoute', () => () => ({ query: routeQuery }))
// `resolve` serves NuxtLink, which builds a new-tab link's href itself.
mockNuxtImport('useRouter', () => () => ({
  push: routerPush,
  replace: routerPush,
  resolve: (to: { name?: string }) => ({ href: `/${to?.name ?? ''}` }),
}))
mockNuxtImport('useRuntimeConfig', () => () => ({
  public: { appUrl: 'https://formy.co.il' },
}))
mockNuxtImport('useAlert', () => () => ({ success: alertSuccess }))
mockNuxtImport('usePaddleCheckout', () => () => ({
  openCheckout,
  releaseCheckout,
  setEventHandler,
}))
mockNuxtImport('useMarketingConversions', () => () => ({
  track: trackMarketingConversion,
}))
mockNuxtImport('useCrisp', () => () => ({ openChat: crispOpenChat }))
mockNuxtImport('useCheckoutEvidence', () => () => ({ begin: evidenceBegin }))

vi.mock('~/api/billing', () => ({
  billingApi: {
    getCheckoutBootstrap,
    getCheckoutRecoveryBootstrap,
  },
}))

// @ts-expect-error Vue SFC imports are transformed by the Nuxt Vitest project.
import CheckoutPage from '../../pages/redirect/checkout.vue'

function mountCheckoutPage() {
  return mount(CheckoutPage, {
    global: {
      stubs: {
        Loader: { template: '<span data-testid="loader" />' },
        Icon: { props: ['name'], template: '<span data-testid="icon" :data-icon="name" />' },
        RouterLink: { template: '<a href="#"><slot /></a>' },
        UButton: {
          props: ['label'],
          emits: ['click'],
          template: '<button type="button" @click="$emit(\'click\')">{{ label }}</button>',
        },
      },
    },
  })
}

beforeEach(() => {
  for (const key of Object.keys(routeQuery)) delete routeQuery[key]
  routerPush.mockReset()
  getCheckoutBootstrap.mockReset()
  getCheckoutRecoveryBootstrap.mockReset()
  openCheckout.mockReset()
  openCheckout.mockResolvedValue(true)
  releaseCheckout.mockReset()
  setEventHandler.mockReset()
  trackMarketingConversion.mockReset()
  evidenceBegin.mockReset()
  evidenceEmit.mockReset()
  evidenceUpdate.mockReset()
  evidenceBegin.mockImplementation(() => ({ emit: evidenceEmit, update: evidenceUpdate }))
})
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

describe('/redirect/checkout recovery', () => {
  it('validates the transaction server-side before opening the same Paddle checkout', async () => {
    routeQuery._ptxn = transactionId
    const bootstrap = {
      client_side_token: 'live_test',
      environment: 'production',
      transaction_id: transactionId,
      flow: 'new_subscription_recovery',
      plan_family: 'basic',
      plan: 'yearly',
    }
    getCheckoutRecoveryBootstrap.mockResolvedValue(bootstrap)

    const wrapper = mountCheckoutPage()
    await flushPromises()

    expect(getCheckoutRecoveryBootstrap).toHaveBeenCalledWith(transactionId)
    expect(openCheckout).toHaveBeenCalledWith({
      attempt: { emit: evidenceEmit, update: evidenceUpdate },
      config: bootstrap,
      transactionId,
      successUrl: 'https://formy.co.il/subscriptions/success',
      context: {
        planFamily: 'basic',
        plan: 'yearly',
        sourceSurface: 'checkout_recovery',
        gate: 'paddle_recovery_email',
        flow: 'new_subscription_recovery',
      },
    })
    expect(getCheckoutBootstrap).not.toHaveBeenCalled()
    expect(wrapper.find('.paddle-checkout-container').exists()).toBe(true)
    expect(wrapper.text()).toContain('מסלול Basic · חיוב שנתי')
    expect(wrapper.text()).toContain('שדות התשלום מוצגים באנגלית')
    expect(wrapper.find('.paddle-checkout-container').attributes('aria-busy')).toBe('true')
    setEventHandler.mock.calls[0][0]({ name: 'checkout.loaded' })
    await flushPromises()
    expect(wrapper.find('.paddle-checkout-container').attributes('aria-busy')).toBe('false')

    wrapper.unmount()
    expect(releaseCheckout).toHaveBeenCalledOnce()
  })

  it('never opens Paddle when the recovery bootstrap rejects the transaction', async () => {
    routeQuery._ptxn = transactionId
    getCheckoutRecoveryBootstrap.mockRejectedValue(new Error('Invalid recovery transaction'))
    vi.spyOn(console, 'error').mockImplementation(() => {})

    const wrapper = mountCheckoutPage()
    await flushPromises()

    expect(getCheckoutRecoveryBootstrap).toHaveBeenCalledWith(transactionId)
    expect(openCheckout).not.toHaveBeenCalled()
    expect(wrapper.text()).toContain('לא הצלחנו לפתוח את עמוד התשלום')
    expect(evidenceEmit).toHaveBeenCalledWith('checkout.failed', { stage: 'bootstrap', reason: 'bootstrap_failed' })
    wrapper.unmount()
  })
})

describe('/redirect/checkout new subscription', () => {
  it('mirrors the server-provided checkout event before opening Paddle', async () => {
    routeQuery.plan = 'basic'
    routeQuery.yearly = 'true'
    const marketingEvent = {
      name: 'InitiateCheckout',
      id: 'checkout:test',
      data: { plan_family: 'basic', billing_interval: 'yearly', value: 468, currency: 'ILS' },
    }
    const bootstrap = {
      client_side_token: 'live_test',
      environment: 'production',
      price_id: 'pri_basic_yearly',
      customer_id: 'ctm_test',
      custom_data: { app: 'formy', marketing_consent: 'granted' },
      marketing_event: marketingEvent,
    }
    getCheckoutBootstrap.mockResolvedValue(bootstrap)

    const wrapper = mountCheckoutPage()
    await flushPromises()

    expect(trackMarketingConversion).toHaveBeenCalledWith(marketingEvent)
    expect(openCheckout).toHaveBeenCalledWith(expect.objectContaining({ bootstrap }))
    wrapper.unmount()
  })
})

describe('/redirect/checkout free trial', () => {
  it('says nothing is charged today, and what is charged when', async () => {
    routeQuery.plan = 'lite'
    getCheckoutBootstrap.mockResolvedValue({
      price_id: 'pri_lite_monthly_trial',
      customer_id: 'ctm_test',
      trial: { days: 14 },
      custom_data: { app: 'formy' },
    })

    const wrapper = mountCheckoutPage()
    await flushPromises()

    expect(wrapper.get('h1').text()).toBe('14 ימים חינם')
    expect(wrapper.text()).toContain('לא תחויבו היום')
    expect(wrapper.text()).toMatch(/יחל חיוב של ₪[\d,]+ לחודש/)
    // Paddle.js redirects to successUrl on its own after completing.
    expect(openCheckout).toHaveBeenCalledWith(expect.objectContaining({
      successUrl: 'https://formy.co.il/subscriptions/success?trial=14',
    }))

    setEventHandler.mock.calls[0][0]({ name: 'checkout.completed' })
    await flushPromises()
    expect(routerPush).toHaveBeenCalledWith({ name: 'subscriptions-success', query: { trial: '14' } })
    wrapper.unmount()
  })

  it('keeps the ordinary copy for a checkout without a trial', async () => {
    routeQuery.plan = 'lite'
    getCheckoutBootstrap.mockResolvedValue({ price_id: 'pri_lite_monthly', customer_id: 'ctm_test', trial: null })

    const wrapper = mountCheckoutPage()
    await flushPromises()

    expect(wrapper.get('h1').text()).toBe('השלמת המנוי')
    setEventHandler.mock.calls[0][0]({ name: 'checkout.completed' })
    await flushPromises()
    expect(routerPush).toHaveBeenCalledWith({ name: 'subscriptions-success' })
    wrapper.unmount()
  })
})

describe('/redirect/checkout resumed trial checkout', () => {
  it('keeps the trial terms when an abandoned trial checkout is resumed', async () => {
    routeQuery._ptxn = transactionId
    getCheckoutRecoveryBootstrap.mockResolvedValue({
      client_side_token: 'live_test',
      environment: 'production',
      transaction_id: transactionId,
      flow: 'new_subscription_recovery',
      plan_family: 'basic',
      plan: 'monthly',
      trial: { days: 14 },
    })

    const wrapper = mountCheckoutPage()
    await flushPromises()

    expect(wrapper.get('h1').text()).toBe('14 ימים חינם')
    expect(openCheckout).toHaveBeenCalledWith(expect.objectContaining({
      successUrl: 'https://formy.co.il/subscriptions/success?trial=14',
    }))
    setEventHandler.mock.calls[0][0]({ name: 'checkout.completed' })
    await flushPromises()
    expect(routerPush).toHaveBeenCalledWith({ name: 'subscriptions-success', query: { trial: '14' } })
    wrapper.unmount()
  })
})

describe('/redirect/checkout order summary', () => {
  // Paddle.js event data: major-unit amounts, after tax and any discount.
  function paddleData(overrides: Record<string, unknown> = {}) {
    return {
      currency_code: 'ILS',
      totals: { subtotal: 35, discount: 0, tax: 0, total: 35 },
      recurring_totals: { subtotal: 35, discount: 0, tax: 0, total: 35 },
      items: [{
        billing_cycle: { interval: 'month', frequency: 1 },
        trial_period: null,
        recurring_totals: { total: 35 },
      }],
      ...overrides,
    }
  }

  function emitPaddleEvent(name: string, data?: unknown) {
    setEventHandler.mock.calls[0][0]({ name, data })
    return flushPromises()
  }

  async function mountNewCheckout(plan: string, bootstrap: Record<string, unknown> = {}, yearly = false) {
    routeQuery.plan = plan
    if (yearly) routeQuery.yearly = 'true'
    getCheckoutBootstrap.mockResolvedValue({ price_id: `pri_${plan}`, customer_id: 'ctm_test', ...bootstrap })
    const wrapper = mountCheckoutPage()
    await flushPromises()
    return wrapper
  }

  it('quotes the price and the renewal before Paddle reports its totals', async () => {
    const wrapper = await mountNewCheckout('basic', {}, true)

    const summary = wrapper.get('[data-testid="checkout-summary"]')
    expect(summary.text()).toContain('מסלול Basic · חיוב שנתי')
    // The yearly plan is billed once a year, not at the per-month headline.
    expect(wrapper.get('[data-testid="checkout-due-today"]').text()).toBe('₪888')
    expect(wrapper.get('[data-testid="checkout-renewal"]').text()).toMatch(/^ואחר כך ₪888 בכל שנה, החל מ-\d+\sב\S+\s\d{4}\.$/)
    // Named once, in the summary, rather than again above the heading.
    expect(wrapper.text().split('מסלול Basic · חיוב שנתי')).toHaveLength(2)
    wrapper.unmount()
  })

  it('switches to the totals Paddle reports, with the discount and tax it applied', async () => {
    const wrapper = await mountNewCheckout('lite')
    expect(wrapper.get('[data-testid="checkout-due-today"]').text()).toBe('₪35')

    await emitPaddleEvent('checkout.loaded', paddleData({
      totals: { subtotal: 35, discount: 7, tax: 0, total: 28 },
    }))

    const summary = wrapper.get('[data-testid="checkout-summary"]')
    expect(summary.findAll('dt').map((term) => term.text()))
      .toEqual(['סכום ביניים', 'הנחה', 'מע״מ ומסים', 'לתשלום היום'])
    expect(summary.findAll('dd').map((value) => value.text())).toEqual(['₪35', '−₪7', '₪0', '₪28'])
    // A first-payment discount does not carry into the renewal.
    expect(wrapper.get('[data-testid="checkout-renewal"]').text()).toContain('₪35 בכל חודש')
    wrapper.unmount()
  })

  const forumDiscount = (interval: string, percent: number, payments: number) => ({
    percent,
    kind: 'partner',
    payments,
    interval,
    partner: { code: 'partner_forum_cpa', name: { he: 'פורום רואי חשבון', en: 'Forum CPA' } },
  })

  it('sends the partner link kept in the tab, and says the member discount the server applied', async () => {
    window.sessionStorage.setItem('formy_credited_ref', 'partner_forum_cpa')
    try {
      const wrapper = await mountNewCheckout('lite', {
        transaction_id: transactionId,
        discount: forumDiscount('monthly', 30, 4),
      })

      expect(getCheckoutBootstrap).toHaveBeenCalledWith('lite', 'monthly', expect.objectContaining({ ref: 'partner_forum_cpa' }))
      expect(wrapper.get('[data-testid="checkout-discount"]').text()).toContain('partner_discount.checkout.after')
      // 30% off the first four monthly payments: today and the next are discounted.
      expect(wrapper.get('[data-testid="checkout-due-today"]').text()).toBe('₪24.50')
      expect(wrapper.get('[data-testid="checkout-renewal"]').text()).toContain('₪24.50 בכל חודש')
      wrapper.unmount()
    } finally {
      window.sessionStorage.removeItem('formy_credited_ref')
    }
  })

  it('quotes the list-price renewal after a partner discount on the first year only', async () => {
    const wrapper = await mountNewCheckout('basic', {
      transaction_id: transactionId,
      discount: forumDiscount('yearly', 10, 1),
    }, true)

    expect(getCheckoutBootstrap).toHaveBeenCalledWith('basic', 'yearly', expect.not.objectContaining({ ref: expect.anything() }))
    expect(wrapper.get('[data-testid="checkout-due-today"]').text()).toBe('₪799.20')
    expect(wrapper.get('[data-testid="checkout-renewal"]').text()).toContain('₪888 בכל שנה')
    wrapper.unmount()
  })

  it('follows Paddle into another currency instead of quoting a shekel renewal', async () => {
    const wrapper = await mountNewCheckout('lite')

    await emitPaddleEvent('checkout.customer.updated', paddleData({
      currency_code: 'USD',
      totals: { subtotal: 9.5, discount: 0, tax: 1.62, total: 11.12 },
      recurring_totals: { total: 11.12 },
    }))

    expect(wrapper.get('[data-testid="checkout-due-today"]').text()).toBe('$11.12')
    expect(wrapper.get('[data-testid="checkout-renewal"]').text()).toContain('$11.12 בכל חודש')
    expect(wrapper.get('[data-testid="checkout-summary"]').text()).not.toContain('₪')
    wrapper.unmount()
  })

  it('shows nothing due today on a free trial, and what follows it', async () => {
    const wrapper = await mountNewCheckout('lite', { trial: { days: 14 } })

    expect(wrapper.get('[data-testid="checkout-due-today"]').text()).toBe('₪0')
    expect(wrapper.get('[data-testid="checkout-renewal"]').text()).toMatch(/^ואחר כך ₪35 בכל חודש, החל מ-/)
    wrapper.unmount()
  })

  it('states the cancellation and refund terms before the card is asked for', async () => {
    const wrapper = await mountNewCheckout('lite')

    const assurances = wrapper.get('[data-testid="checkout-assurances"]')
    expect(assurances.text()).toContain('ביטול בכל עת בהגדרות החיוב')
    expect(assurances.text()).toContain('החזר מלא בתוך 14 יום מהחיוב')
    // A new tab: leaving this one would throw away the card details typed so far.
    const policyLink = assurances.get('a')
    expect(policyLink.text()).toContain('מדיניות ההחזרים')
    expect(policyLink.attributes('href')).toBe('/refund-policy')
    expect(policyLink.attributes('target')).toBe('_blank')
    // Paddle's footer and the card statement name Paddle, not Formy.
    expect(wrapper.get('[data-testid="checkout-merchant-note"]').text()).toContain('Merchant of Record')
    expect(wrapper.text()).toContain('לא בכרטיס ישראכרט מקומי')
    wrapper.unmount()
  })

  it('explains a declined payment in Hebrew and clears it on the next attempt', async () => {
    const wrapper = await mountNewCheckout('lite')
    await emitPaddleEvent('checkout.loaded', paddleData())
    expect(wrapper.find('[data-testid="checkout-payment-declined"]').exists()).toBe(false)

    await emitPaddleEvent('checkout.payment.failed', paddleData())

    const declined = wrapper.get('[data-testid="checkout-payment-declined"]')
    expect(declined.attributes('role')).toBe('alert')
    expect(declined.text()).toContain('התשלום לא עבר, והחיוב לא בוצע.')
    expect(decodeURIComponent(declined.get('[data-testid="checkout-declined-whatsapp"]').attributes('href')!))
      .toContain('מסלול Lite')
    // Paddle keeps its form open for another card: no retry screen, no teardown.
    expect(wrapper.findAll('button').map((button) => button.text())).not.toContain('לנסות שוב')
    expect(wrapper.find('.paddle-checkout-container').attributes('aria-busy')).toBe('false')
    expect(releaseCheckout).not.toHaveBeenCalled()

    await emitPaddleEvent('checkout.payment.initiated', paddleData())
    expect(wrapper.find('[data-testid="checkout-payment-declined"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('adds nothing up when the checkout only replaces a payment method', async () => {
    routeQuery._ptxn = transactionId
    getCheckoutRecoveryBootstrap.mockResolvedValue({
      client_side_token: 'live_test',
      environment: 'production',
      transaction_id: transactionId,
      flow: 'payment_method_update',
    })

    const wrapper = mountCheckoutPage()
    await flushPromises()
    await emitPaddleEvent('checkout.loaded', paddleData({
      totals: { subtotal: 0, discount: 0, tax: 0, total: 0 },
    }))

    expect(wrapper.get('h1').text()).toBe('עדכון אמצעי התשלום')
    expect(wrapper.find('[data-testid="checkout-summary"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="checkout-assurances"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('drops the summary when the plan cannot be bought at all', async () => {
    routeQuery.plan = 'pro'
    getCheckoutBootstrap.mockRejectedValue(Object.assign(new Error('settled'), {
      status: 400,
      data: { message: 'כבר קיים מנוי פעיל.' },
    }))
    vi.spyOn(console, 'error').mockImplementation(() => {})

    const wrapper = mountCheckoutPage()
    await flushPromises()

    expect(wrapper.text()).toContain('כבר קיים מנוי פעיל.')
    expect(wrapper.find('[data-testid="checkout-summary"]').exists()).toBe(false)
    wrapper.unmount()
  })
})

describe('/redirect/checkout failure messaging', () => {
  const GENERIC = 'לא הצלחנו לפתוח את עמוד התשלום. נסו שוב, ואם הבעיה נמשכת פנו לתמיכה.'
  const RETRY_LABEL = 'לנסות שוב'

  function rejectBootstrap({ status, message }: { status?: number, message?: string }) {
    const error: any = new Error('checkout bootstrap failed')
    if (status !== undefined) error.status = status
    if (message !== undefined) error.data = { message }
    getCheckoutBootstrap.mockRejectedValue(error)
  }

  async function mountFailedCheckout(options: { status?: number, message?: string }) {
    routeQuery.plan = 'pro'
    rejectBootstrap(options)
    const wrapper = mountCheckoutPage()
    await flushPromises()
    return wrapper
  }

  it('shows the server explanation instead of generic retry copy for a settled subscription', async () => {
    const serverMessage = 'כבר קיים מנוי פעיל.'
    const wrapper = await mountFailedCheckout({ status: 400, message: serverMessage })

    expect(wrapper.text()).toContain(serverMessage)
    expect(wrapper.text()).not.toContain(GENERIC)
    wrapper.unmount()
  })

  it('hides the retry action when retrying cannot change the outcome', async () => {
    const wrapper = await mountFailedCheckout({
      status: 400,
      message: 'יש מנוי בפיגור בתשלום. עדכנו את פרטי החיוב בעמוד התשלומים.',
    })

    expect(wrapper.text()).not.toContain(RETRY_LABEL)
    // The escape hatch must survive: the user still needs a way out.
    expect(wrapper.text()).toContain('חזרה למסלולים')
    wrapper.unmount()
  })

  it('offers support instead of a dead end when the plan cannot be bought', async () => {
    // A plan advertised with no Paddle price behind it: retrying reruns the
    // same error, so the only useful action left is talking to us.
    const wrapper = await mountFailedCheckout({
      status: 422,
      message: 'לא ניתן לרכוש את המסלול הזה כרגע. פנו אלינו לתמיכה ונסדר לכם את זה.',
    })

    expect(wrapper.text()).toContain('לא ניתן לרכוש את המסלול הזה כרגע')
    expect(wrapper.text()).not.toContain(RETRY_LABEL)

    const supportButton = wrapper.findAll('button').find((b) => b.text() === 'פנייה לתמיכה')
    expect(supportButton).toBeDefined()
    await supportButton!.trigger('click')
    expect(crispOpenChat).toHaveBeenCalled()
    wrapper.unmount()
  })

  it('offers a WhatsApp chat that names the plan when the checkout fails', async () => {
    const wrapper = await mountFailedCheckout({ status: 502 })

    const link = wrapper.get('[data-testid="checkout-whatsapp"]')
    expect(link.attributes('href')).toMatch(/^https:\/\/wa\.me\/\d+\?text=/)
    const prefill = decodeURIComponent(link.attributes('href')!.split('?text=')[1])
    expect(prefill).toContain('מסלול Pro')
    expect(prefill).not.toContain('מסלול מסלול')
    // One WhatsApp line at a time: the failure's own replaces the question one.
    expect(wrapper.find('[data-testid="checkout-question-whatsapp"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('keeps the retry action for a transient upstream failure', async () => {
    const wrapper = await mountFailedCheckout({
      status: 502,
      message: 'לא הצלחנו להתחיל כרגע את תהליך התשלום. נסו שוב בעוד רגע, ואם הבעיה נמשכת פנו לתמיכה.',
    })

    expect(wrapper.text()).toContain(RETRY_LABEL)
    wrapper.unmount()
  })

  it('keeps the retry action while a parallel checkout holds the lock', async () => {
    const wrapper = await mountFailedCheckout({ status: 429, message: 'תהליך תשלום כבר נפתח.' })

    expect(wrapper.text()).toContain(RETRY_LABEL)
    wrapper.unmount()
  })

  it('says billing is being updated, calmly and with a retry, during a re-seal', async () => {
    // A re-seal's entitlement write freeze (api/app/Service/Plans/EntitlementWritesFrozen.php).
    routeQuery.plan = 'pro'
    getCheckoutBootstrap.mockRejectedValue(Object.assign(new Error('checkout bootstrap failed'), {
      status: 503,
      data: { code: 'billing_updating', retry_after: 120, message: 'Billing is being updated.' },
    }))
    const wrapper = mountCheckoutPage()
    await flushPromises()

    // The Nuxt project echoes i18n keys (test/nuxt/setup.ts).
    expect(wrapper.text()).toContain('billing_updating.title')
    expect(wrapper.text()).toContain('billing_updating.description')
    expect(wrapper.text()).not.toContain(GENERIC)
    expect(wrapper.text()).toContain(RETRY_LABEL)
    const icons = wrapper.findAll('[data-testid="icon"]').map((icon) => icon.attributes('data-icon'))
    expect(icons).toContain('i-lucide-clock')
    expect(icons).not.toContain('i-lucide-triangle-alert')

    getCheckoutBootstrap.mockClear()
    const retry = wrapper.findAll('button').find((button) => button.text() === RETRY_LABEL)
    await retry!.trigger('click')
    await flushPromises()
    expect(getCheckoutBootstrap).toHaveBeenCalledOnce()
    wrapper.unmount()
  })

  it('keeps the retry action when the request never reached the server', async () => {
    const wrapper = await mountFailedCheckout({})

    expect(wrapper.text()).toContain(GENERIC)
    expect(wrapper.text()).toContain(RETRY_LABEL)
    wrapper.unmount()
  })

  it('does not offer a retry that would re-read the same missing plan parameter', async () => {
    const wrapper = mountCheckoutPage()
    await flushPromises()

    expect(wrapper.text()).toContain('חסרים פרטי מסלול.')
    expect(wrapper.text()).not.toContain(RETRY_LABEL)
    expect(evidenceEmit).toHaveBeenCalledWith('checkout.failed', { stage: 'bootstrap', reason: 'invalid_plan' })
    wrapper.unmount()
  })

  it.each([false, true])('offers retry when SDK download pending=%s instead of declaring checkout open', async (pending) => {
    vi.useFakeTimers()
    if (pending) openCheckout.mockImplementation(() => new Promise(() => {}))
    routeQuery.plan = 'basic'
    getCheckoutBootstrap.mockResolvedValue({ price_id: 'pri_test', customer_id: 'ctm_test' })
    const wrapper = mountCheckoutPage()
    await flushPromises()
    expect(wrapper.find('.paddle-checkout-container').attributes('aria-busy')).toBe('true')
    // While the payment form loads, a person is one tap away.
    expect(decodeURIComponent(wrapper.get('[data-testid="checkout-question-whatsapp"]').attributes('href')!))
      .toContain('מסלול Basic')
    await vi.advanceTimersByTimeAsync(20000)
    expect(wrapper.text()).toContain(RETRY_LABEL)
    expect(evidenceEmit).toHaveBeenCalledWith('checkout.failed', { stage: 'sdk', reason: 'timeout' })
    expect(releaseCheckout).toHaveBeenCalled()
    wrapper.unmount()
  })

  it('never launches a late bootstrap after the visitor leaves', async () => {
    routeQuery.plan = 'basic'
    let resolve: (bootstrap: unknown) => void = () => {}
    getCheckoutBootstrap.mockImplementation(() => new Promise(done => { resolve = done }))
    const wrapper = mountCheckoutPage()
    wrapper.unmount()
    resolve({ price_id: 'pri_test', customer_id: 'ctm_test' })
    await flushPromises()
    expect(openCheckout).not.toHaveBeenCalled()
    expect(evidenceEmit).not.toHaveBeenCalledWith('checkout.completion_reported')
  })
})
