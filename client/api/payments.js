import { apiService } from './base'
import { formPathSegment, rejectingThrows } from '~/lib/forms/form-path-segment.js'
import { pathSegment } from '~/lib/api/path-segment.js'

/**
 * Payments in forms: the workspace's payment-provider connections.
 *
 * Listing is open to every member (the form editor picks a terminal from it);
 * every change is admin-only. All of it is gated server-side by
 * PaymentsAvailability, except that stored terminals stay listed, and
 * disconnecting is the one action that works while payments are unavailable
 * (off, or the plan no longer includes them): retreat always works. The
 * credentials go up once, are checked against Cardcom and stored encrypted;
 * nothing secret ever comes back down.
 */
export const paymentsApi = rejectingThrows({
  connections: {
    list: (workspaceId, options) =>
      apiService.get(`/open/workspaces/${pathSegment(workspaceId)}/payment-connections`, options),
    // Checks the terminal number and API name against Cardcom, then stores
    // them. 201 for a new connection, 200 when it reconnects a removed one.
    create: (workspaceId, data) =>
      apiService.post(`/open/workspaces/${pathSegment(workspaceId)}/payment-connections`, data),
    // `label` renames; `api_name` replaces the key, checked first.
    update: (workspaceId, connectionId, data) =>
      apiService.patch(`/open/workspaces/${pathSegment(workspaceId)}/payment-connections/${pathSegment(connectionId)}`, data),
    check: (workspaceId, connectionId) =>
      apiService.post(`/open/workspaces/${pathSegment(workspaceId)}/payment-connections/${pathSegment(connectionId)}/check`),
    delete: (workspaceId, connectionId) =>
      apiService.delete(`/open/workspaces/${pathSegment(workspaceId)}/payment-connections/${pathSegment(connectionId)}`),
  },

  /**
   * The payer's side of one payment, reached with the resume token they got on
   * submitting. No session: the token is the only key, and these answer even
   * after the form was closed or password-protected. None retries by itself,
   * because opening a page creates one at Cardcom and the callers keep their
   * own schedule.
   */
  respondent: {
    show: (slug, token, options = {}) =>
      apiService.get(`/forms/${formPathSegment(slug)}/payments/${pathSegment(token)}`, { retry: 0, ...options }),
    // `newTab`: opened from a form embedded on another site, so the payer comes
    // back to a page that tells them they can close it.
    checkout: (slug, token, { newTab = false } = {}) =>
      apiService.post(`/forms/${formPathSegment(slug)}/payments/${pathSegment(token)}/checkout`, newTab ? { new_tab: true } : {}, { retry: 0 }),
    // Asks Cardcom now instead of waiting for its webhook.
    verify: (slug, token) =>
      apiService.post(`/forms/${formPathSegment(slug)}/payments/${pathSegment(token)}/verify`, null, { retry: 0 }),
  },

  /**
   * One response's payment, for the people who own the form. Each answers
   * with the payment as it now stands, except `link`, which hands out the
   * payer's link (audited) while the payment can still be paid. None retries
   * by itself: `check` asks Cardcom, and `cancel` is the owner's decision.
   */
  owner: {
    check: (formId, submissionId) =>
      apiService.post(`/open/forms/${formPathSegment(formId)}/submissions/${formPathSegment(submissionId)}/payment/check`, null, { retry: 0 }),
    link: (formId, submissionId) =>
      apiService.post(`/open/forms/${formPathSegment(formId)}/submissions/${formPathSegment(submissionId)}/payment/link`, null, { retry: 0 }),
    cancel: (formId, submissionId) =>
      apiService.post(`/open/forms/${formPathSegment(formId)}/submissions/${formPathSegment(submissionId)}/payment/cancel`, null, { retry: 0 }),
  },
})
