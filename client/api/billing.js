import { apiService } from './base'
import { pathSegment, rejectingThrows } from '~/lib/api/path-segment.js'

const BASE_PATH = '/subscription'

export const billingApi = rejectingThrows({
  // Subscription operations
  getOverview: (options) => apiService.get(`${BASE_PATH}/overview`, options),
  getUsersCount: (options) => apiService.get(`${BASE_PATH}/users-count`, options),
  getSubscription: (options) => apiService.get(BASE_PATH, options),
  updateCustomerDetails: (data) => apiService.put(`${BASE_PATH}/update-customer-details`, data),
  getPaddleConfig: (options) => apiService.get(`${BASE_PATH}/paddle-config`, options),
  getCheckoutBootstrap: (subscription, plan, data) =>
    apiService.post(`${BASE_PATH}/checkout/${pathSegment(subscription)}/${pathSegment(plan)}/bootstrap`, data),
  getCheckoutRecoveryBootstrap: (transactionId) =>
    apiService.post(`${BASE_PATH}/checkout/recovery/bootstrap`, { transaction_id: transactionId }),
  // A partner's member discount for the caller's first checkout; `ref` is the
  // partner link kept in the tab (lib/auth/credited-ref.js).
  getPartnerOffer: (ref, options) =>
    apiService.get(`${BASE_PATH}/partner-offer`, { ...options, params: ref ? { ref } : {} }),
  getBillingPortal: (options) => apiService.get(`${BASE_PATH}/billing-portal`, options),
  getTransactionInvoice: (transactionId, options) =>
    apiService.get(`${BASE_PATH}/transactions/${pathSegment(transactionId)}/invoice`, options),
  // Swap an existing active subscription to a different self-serve family
  // (lite|basic|pro) and/or interval (monthly|yearly). Prorated immediately
  // server-side. `data` = { workspace_id, plan, interval }.
  changePlan: (data) => apiService.post(`${BASE_PATH}/change-plan`, data),
  // Cancel at the end of the paid period (never immediately) and undo a
  // pending cancellation. Both act on the caller's own subscription.
  cancelSubscription: (data) => apiService.post(`${BASE_PATH}/cancel`, data || {}),
  resumeSubscription: () => apiService.post(`${BASE_PATH}/resume`, {}),
  // The nonprofit / student discount: the caller's own request. `submit`
  // takes the FormData built by lib/billing/discount-eligibility.js (it
  // carries the proof file), so it is never retried automatically.
  discountRequest: {
    get: (options) => apiService.get(`${BASE_PATH}/discount-request`, options),
    submit: (formData) => apiService.post(`${BASE_PATH}/discount-request`, formData, { retry: 0 }),
    withdraw: () => apiService.delete(`${BASE_PATH}/discount-request`, { retry: 0 }),
  },
})