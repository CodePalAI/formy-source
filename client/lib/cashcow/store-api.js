/*
 * The settings page CashCow frames (/cashcow/app) has no Formy user — its
 * cookies never arrive cross-site — so it calls with a store session in
 * `X-Formy-CashCow-Session`, through a plain fetch that knows nothing about
 * Formy's sign-in (a 401 here means the store session lapsed, not that
 * someone was signed out). Signed-in Formy pages use api/cashcow.js.
 */

import { pathSegment, rejectingThrows } from '../api/path-segment.js'

export const CASHCOW_SESSION_HEADER = 'X-Formy-CashCow-Session'

export function createCashCowStoreApi({ baseURL, getSession }) {
  const request = (path, options = {}) => {
    const session = getSession?.()
    return $fetch(path, {
      baseURL,
      retry: 0,
      ...options,
      headers: {
        Accept: 'application/json',
        ...(session ? { [CASHCOW_SESSION_HEADER]: session } : {}),
        ...(options.headers || {}),
      },
    })
  }

  return rejectingThrows({
    launch: (signedRequest) => request('/cashcow/app/sessions', {
      method: 'POST',
      body: { signed_request: signedRequest },
    }),
    state: () => request('/cashcow/app/state'),
    createLinkRequest: () => request('/cashcow/app/link-requests', { method: 'POST' }),
    linkRequest: (id) => request(`/cashcow/app/link-requests/${pathSegment(id)}`),
    cancelLinkRequest: (id) => request(`/cashcow/app/link-requests/${pathSegment(id)}/cancel`, { method: 'POST' }),
    disconnect: () => request('/cashcow/app/connection', { method: 'DELETE' }),
    get: (path, options = {}) => request(`/cashcow/app${path}`, options),
    post: (path, body, options = {}) => request(`/cashcow/app${path}`, { method: 'POST', body, ...options }),
    put: (path, body, options = {}) => request(`/cashcow/app${path}`, { method: 'PUT', body, ...options }),
    patch: (path, body, options = {}) => request(`/cashcow/app${path}`, { method: 'PATCH', body, ...options }),
    delete: (path, options = {}) => request(`/cashcow/app${path}`, { method: 'DELETE', ...options }),
  })
}
