import { apiService } from './base'
import { formPathSegment, rejectingThrows } from '~/lib/forms/form-path-segment.js'
import { pathSegment } from '~/lib/api/path-segment.js'

const BASE_PATH = '/moderator'

export const adminApi = rejectingThrows({
  // User management
  fetchUser: (identifier, options) => apiService.get(`${BASE_PATH}/fetch-user/${pathSegment(identifier)}`, options),
  // Candidate search for the support desk: partial name/email/form slug.
  // `fetch-user` only ever resolved exact identifiers.
  searchUsers: (query, options) => apiService.get(`${BASE_PATH}/search-users`, { params: { q: query }, ...options }),
  // The audit trail scoped to one account (the full audit tab is admin-only).
  userActivity: (userId, options) => apiService.get(`${BASE_PATH}/users/${pathSegment(userId)}/activity`, options),
  impersonate: (userId, options) => apiService.post(`${BASE_PATH}/impersonate/${pathSegment(userId)}`, null, options),
  blockUser: (data) => apiService.post(`${BASE_PATH}/block-user`, data),
  unblockUser: (data) => apiService.post(`${BASE_PATH}/unblock-user`, data),

  // Template management
  createTemplate: (data) => apiService.post(`${BASE_PATH}/create-template`, data),

  // Subscription management
  applyDiscount: (data) => apiService.patch(`${BASE_PATH}/apply-discount`, data),
  extendTrial: (data) => apiService.patch(`${BASE_PATH}/extend-trial`, data),
  // Emails the user an invitation to a free plan of any tier. Payload:
  // { user_id, tier, duration_amount, duration_unit }. Nothing is granted
  // until the user accepts the emailed link.
  offerPlanSubscription: (data) => apiService.post(`${BASE_PATH}/grant-plan-subscription`, data),
  // Self-service plan switch for admins (testing): { tier: 'free' | 'pro' }.
  setSelfPlanTier: (data) => apiService.post(`${BASE_PATH}/self/plan-tier`, data),
  cancelSubscription: (data) => apiService.patch(`${BASE_PATH}/cancellation-subscription`, data),
  sendPasswordResetEmail: (data) => apiService.patch(`${BASE_PATH}/send-password-reset-email`, data),
  sendVerificationEmail: (data) => apiService.post(`${BASE_PATH}/send-verification-email`, data),
  clearUserCache: (data) => apiService.post(`${BASE_PATH}/clear-user-cache`, data),
  disableTwoFactor: (data) => apiService.post(`${BASE_PATH}/disable-two-factor-authentication`, data),

  // Discount verification queue
  discountRequests: {
    list: (params = {}, options) => apiService.get(`${BASE_PATH}/discount-requests`, { params, ...options }),
    approve: (id, data = {}) => apiService.post(`${BASE_PATH}/discount-requests/${pathSegment(id)}/approve`, data, { retry: 0 }),
    reject: (id, data = {}) => apiService.post(`${BASE_PATH}/discount-requests/${pathSegment(id)}/reject`, data, { retry: 0 }),
    proofLink: (id) => apiService.post(`${BASE_PATH}/discount-requests/${pathSegment(id)}/proof-link`, {}, { retry: 0 }),
  },

  // Billing management
  billing: {
    getCustomer: (userId, options) => apiService.get(`${BASE_PATH}/billing/${pathSegment(userId)}/customer`, options),
    updateCustomer: (data) => apiService.patch(`${BASE_PATH}/billing/customer`, data),
    getSubscriptions: (userId, options) => apiService.get(`${BASE_PATH}/billing/${pathSegment(userId)}/subscriptions`, options),
    getPayments: (userId, options) => apiService.get(`${BASE_PATH}/billing/${pathSegment(userId)}/payments`, options)
  },

  // Form management
  forms: {
    list: (userId, options) => apiService.get(`${BASE_PATH}/forms/${formPathSegment(userId)}/forms`, options),
    getDeleted: (userId, options) => apiService.get(`${BASE_PATH}/forms/${formPathSegment(userId)}/deleted-forms`, options),
    restore: (slug, expectedRevision) => apiService.patch(`${BASE_PATH}/forms/${formPathSegment(slug)}/restore`, { expected_revision: expectedRevision }, { retry: 0 })
  },

  // Per-account feature flags. Both calls return the full flag list for the
  // user, so a successful write refreshes the panel without a second fetch.
  featureFlags: {
    list: (userId, options) => apiService.get(`${BASE_PATH}/users/${pathSegment(userId)}/feature-flags`, options),
    set: (userId, data) => apiService.post(`${BASE_PATH}/users/${pathSegment(userId)}/feature-flags`, data)
  },

  // "עין שנייה" for one account: the proposal-review allowlist for every
  // workspace it administers. Both calls return the account's whole state.
  reviewAccess: {
    get: (userId, options) => apiService.get(`${BASE_PATH}/users/${pathSegment(userId)}/review-access`, options),
    set: (userId, data) => apiService.post(`${BASE_PATH}/users/${pathSegment(userId)}/review-access`, data)
  }
})