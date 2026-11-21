// Mirrors App\Service\Billing\PaymentMethodUpdateLink on the API: the redirect
// page mints a fresh Paddle portal session and, with this intent, opens it on
// the payment-method page instead of the portal overview.
export const PAYMENT_METHOD_INTENT = 'payment_method'

export const paymentMethodUpdateRoute = Object.freeze({
  name: 'redirect-billing-portal',
  query: { intent: PAYMENT_METHOD_INTENT },
})

export function billingPortalQuery(intent) {
  return intent === PAYMENT_METHOD_INTENT ? { intent: PAYMENT_METHOD_INTENT } : {}
}
