import { ref, shallowRef } from 'vue'
import { checkoutEvidenceProperties, createCheckoutEvidence } from '../lib/billing/checkout-evidence.js'

const PADDLE_SCRIPT_ID = 'paddle-js'
const PADDLE_SCRIPT_URL = 'https://cdn.paddle.com/paddle/v2/paddle.js'

export const FORMY_CHECKOUT_SETTINGS = {
  displayMode: 'inline',
  frameInitialHeight: '760',
  frameStyle: 'width:100%;min-width:312px;background-color:transparent;border:none;',
  frameTarget: 'paddle-checkout-container',
  locale: 'en',
  theme: 'light',
  variant: 'one-page',
}

/**
 * Added for an approved nonprofit's or student's checkout, which opens on a
 * transaction the server created with the discount already applied. Paddle
 * lets a buyer remove an applied discount, or replace it with a code, unless
 * told otherwise; either would quietly cost them half the price.
 */
export const DISCOUNTED_CHECKOUT_SETTINGS = {
  allowDiscountRemoval: false,
  showAddDiscounts: false,
}

let paddleLoadPromise = null
let initializedToken = null
let initializedEnvironment = null
let activeEventHandler = null
let checkoutOpenPromise = null
let checkoutIsOpen = false

export function mapPaddleCheckoutEvent(event, context = {}) {
  const eventNames = {
    'checkout.loaded': 'checkout.opened',
    'checkout.payment.error': 'checkout.failed',
    'checkout.payment.failed': 'checkout.failed',
    'checkout.completed': 'checkout.completion_reported',
    'checkout.closed': 'checkout.closed',
    'checkout.error': 'checkout.failed',
  }
  const eventName = eventNames[event?.name]
  if (!eventName) return null

  const data = event?.data || {}
  const customData = data.custom_data || {}
  return {
    eventName,
    metadata: checkoutEvidenceProperties({
      provider: 'paddle',
      flow: context.flow || 'new_subscription',
      plan_family: context.planFamily ?? customData.plan_family,
      billing_interval: context.plan ?? customData.plan,
      source_surface: context.sourceSurface ?? customData.source_surface,
      gate: context.gate ?? customData.gate,
      transaction_id: data.transaction_id || context.transactionId,
      stage: eventName === 'checkout.failed' ? (event.name === 'checkout.error' ? 'sdk' : 'payment') : undefined,
      reason: eventName === 'checkout.failed' ? (event.name === 'checkout.error' ? 'provider_error' : 'payment_failed') : undefined,
    }),
  }
}

function dispatchPaddleEvent(event) {
  activeEventHandler?.(event)
}

function loadPaddleScript() {
  if (window.Paddle?.Checkout) {
    return Promise.resolve(window.Paddle)
  }

  if (!paddleLoadPromise) {
    paddleLoadPromise = new Promise((resolve, reject) => {
      const existingScript = document.getElementById(PADDLE_SCRIPT_ID)
      if (existingScript) {
        existingScript.addEventListener('load', () => resolve(window.Paddle), { once: true })
        existingScript.addEventListener('error', () => {
          existingScript.remove()
          reject(new Error('Failed to load Paddle.js'))
        }, { once: true })
        return
      }

      const script = document.createElement('script')
      script.id = PADDLE_SCRIPT_ID
      script.src = PADDLE_SCRIPT_URL
      script.async = true
      script.onload = () => resolve(window.Paddle)
      script.onerror = () => {
        script.remove()
        reject(new Error('Failed to load Paddle.js'))
      }
      document.head.appendChild(script)
    }).catch((error) => {
      paddleLoadPromise = null
      throw error
    })
  }

  return paddleLoadPromise
}

function initializePaddle(paddle, config) {
  if (!config?.client_side_token) {
    throw new Error('Missing Paddle client-side token')
  }

  const environment = config.environment === 'sandbox' ? 'sandbox' : 'production'
  if (initializedToken && (initializedToken !== config.client_side_token || initializedEnvironment !== environment)) {
    throw new Error('Paddle is already initialized for another environment')
  }

  if (!initializedToken) {
    if (environment === 'sandbox') {
      paddle.Environment.set('sandbox')
    }
    paddle.Initialize({
      token: config.client_side_token,
      eventCallback: dispatchPaddleEvent,
      checkout: { settings: FORMY_CHECKOUT_SETTINGS },
    })
    initializedToken = config.client_side_token
    initializedEnvironment = environment
  }

  return paddle
}

export function createPaddleCheckout({ amplitude, evidence = createCheckoutEvidence({ logEvent: amplitude.logEvent }), paddleLoader = loadPaddleScript }) {
  const checkoutContext = ref({})
  const uiEventHandler = shallowRef(null)
  let activeAttempt = null
  let generation = 0
  let completionReported = false

  function releaseCheckout() {
    generation++
    activeAttempt = null
    if (activeEventHandler === handlePaddleEvent) {
      checkoutIsOpen = false
      checkoutOpenPromise = null
      activeEventHandler = null
    }
  }

  function handlePaddleEvent(event) {
    if (!activeAttempt) return
    if (completionReported && event?.name !== 'checkout.completed') return
    const transactionId = event?.data?.transaction_id
    if (transactionId && checkoutContext.value.transactionId && transactionId !== checkoutContext.value.transactionId) return
    if (typeof transactionId === 'string' && /^txn_[a-z0-9]{26}$/.test(transactionId)) {
      checkoutContext.value.transactionId = transactionId
    }
    const mapped = mapPaddleCheckoutEvent(event, checkoutContext.value)
    if (mapped) {
      activeAttempt.emit(mapped.eventName, mapped.metadata)
    }
    if (event?.name === 'checkout.completed') completionReported = true
    if (event?.name === 'checkout.closed' || event?.name === 'checkout.error') {
      releaseCheckout()
    }
    uiEventHandler.value?.(event)
  }

  function setEventHandler(handler) {
    uiEventHandler.value = handler
  }

  function openCheckout({ config, bootstrap, transactionId, successUrl, context = {}, attempt }) {
    if (checkoutIsOpen || checkoutOpenPromise) {
      return checkoutOpenPromise || Promise.resolve(false)
    }

    // A discounted checkout arrives as a transaction the server already
    // created; everything else is created by Paddle.js from the items.
    const checkoutTransactionId = transactionId || bootstrap?.transaction_id || null
    const discounted = Boolean(bootstrap?.discount)

    checkoutIsOpen = true
    checkoutContext.value = { ...context, transactionId: checkoutTransactionId }
    const operation = ++generation
    completionReported = false
    activeAttempt = attempt || evidence.begin({
      provider: 'paddle',
      flow: context.flow || 'new_subscription',
      plan_family: context.planFamily || bootstrap?.custom_data?.plan_family,
      billing_interval: context.plan || bootstrap?.custom_data?.plan,
      source_surface: context.sourceSurface || bootstrap?.custom_data?.source_surface,
      gate: context.gate || bootstrap?.custom_data?.gate,
      transaction_id: checkoutTransactionId,
    })
    activeAttempt.emit('checkout.open_requested')
    activeEventHandler = handlePaddleEvent
    checkoutOpenPromise = paddleLoader()
      .then((paddle) => {
        // Navigation can release this instance while the SDK is downloading.
        // A late resolution must not open a checkout on the next page.
        if (operation !== generation || activeEventHandler !== handlePaddleEvent) return false
        initializePaddle(paddle, config)
        const options = {
          settings: {
            ...FORMY_CHECKOUT_SETTINGS,
            ...(discounted ? DISCOUNTED_CHECKOUT_SETTINGS : {}),
            successUrl,
          },
        }

        if (checkoutTransactionId) {
          options.transactionId = checkoutTransactionId
        } else {
          options.items = [{ priceId: bootstrap.price_id, quantity: 1 }]
          options.customer = { id: bootstrap.customer_id }
          options.customData = bootstrap.custom_data
        }

        paddle.Checkout.open(options)
        return true
      })
      .catch((error) => {
        if (operation === generation) {
          activeAttempt?.emit('checkout.failed', { stage: 'sdk', reason: 'load_failed' })
          releaseCheckout()
        }
        throw error
      })

    return checkoutOpenPromise
  }

  return {
    openCheckout,
    releaseCheckout,
    setEventHandler,
  }
}

export function usePaddleCheckout() {
  return createPaddleCheckout({ amplitude: useAmplitude(), evidence: useCheckoutEvidence() })
}

export function __resetPaddleCheckoutForTests() {
  paddleLoadPromise = null
  initializedToken = null
  initializedEnvironment = null
  activeEventHandler = null
  checkoutOpenPromise = null
  checkoutIsOpen = false
}