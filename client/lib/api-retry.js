import { httpStatusOf } from './sentry/httpStatus.js'
import { billingUpdating } from './billing-updating.js'

// ofetch's transient defaults, excluding 429: retrying immediately ignores Retry-After.
export const API_RETRY_STATUS_CODES = [408, 409, 425, 500, 502, 503, 504]

export function shouldRetryApiQuery(failureCount, error) {
  const status = httpStatusOf(error)
  if (status >= 400 && status < 500 && status !== 408) return false
  return failureCount < 3
}

export function shouldRetryApiMutation(failureCount, error) {
  const status = httpStatusOf(error)
  if (status >= 400 && status < 500) return false
  // Billing being updated lasts minutes, not the second a retry waits.
  if (billingUpdating(error)) return false
  return failureCount < 1
}
