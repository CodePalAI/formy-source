export const CHECKOUT_RECOVERY_FLOWS = Object.freeze({
  NEW_SUBSCRIPTION: 'new_subscription_recovery',
  PAYMENT_METHOD_UPDATE: 'payment_method_update',
})

const PLAN_FAMILIES = new Set(['lite', 'basic', 'pro'])
const BILLING_INTERVALS = new Set(['monthly', 'yearly'])
const PADDLE_ENVIRONMENTS = new Set(['sandbox', 'production'])

export function normalizeCheckoutRecoveryBootstrap(bootstrap, expectedTransactionId) {
  if (!bootstrap || bootstrap.transaction_id !== expectedTransactionId) {
    throw new Error('Invalid checkout recovery response')
  }
  if (typeof bootstrap.client_side_token !== 'string' || !bootstrap.client_side_token.trim()) {
    throw new Error('Invalid checkout recovery response')
  }
  if (!PADDLE_ENVIRONMENTS.has(bootstrap.environment)) {
    throw new Error('Invalid checkout recovery response')
  }

  if (bootstrap.flow === CHECKOUT_RECOVERY_FLOWS.NEW_SUBSCRIPTION) {
    if (!PLAN_FAMILIES.has(bootstrap.plan_family) || !BILLING_INTERVALS.has(bootstrap.plan)) {
      throw new Error('Invalid checkout recovery response')
    }

    const trialDays = Number(bootstrap.trial?.days)
    return {
      client_side_token: bootstrap.client_side_token,
      environment: bootstrap.environment,
      transaction_id: bootstrap.transaction_id,
      flow: bootstrap.flow,
      plan_family: bootstrap.plan_family,
      plan: bootstrap.plan,
      // A resumed checkout that opened on the plan's free trial.
      ...(Number.isInteger(trialDays) && trialDays > 0 ? { trial: { days: trialDays } } : {}),
    }
  }

  if (bootstrap.flow === CHECKOUT_RECOVERY_FLOWS.PAYMENT_METHOD_UPDATE) {
    return {
      client_side_token: bootstrap.client_side_token,
      environment: bootstrap.environment,
      transaction_id: bootstrap.transaction_id,
      flow: bootstrap.flow,
      plan_family: null,
      plan: null,
    }
  }

  throw new Error('Invalid checkout recovery response')
}

export function checkoutRecoverySuccessPath(flow) {
  if (flow === CHECKOUT_RECOVERY_FLOWS.NEW_SUBSCRIPTION) {
    return '/subscriptions/success'
  }
  if (flow === CHECKOUT_RECOVERY_FLOWS.PAYMENT_METHOD_UPDATE) {
    return '/home'
  }

  throw new Error('Invalid checkout recovery flow')
}

export function checkoutRecoveryCompletionRoute(flow) {
  if (flow === CHECKOUT_RECOVERY_FLOWS.NEW_SUBSCRIPTION) {
    return { name: 'subscriptions-success' }
  }
  if (flow === CHECKOUT_RECOVERY_FLOWS.PAYMENT_METHOD_UPDATE) {
    return { name: 'home' }
  }

  throw new Error('Invalid checkout recovery flow')
}
