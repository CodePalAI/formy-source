/**
 * Billing being updated, as the browser meets it.
 *
 * While a native entitlement re-seal holds the entitlement write freeze
 * (scripts/native-entitlement-seal.sh, api/app/Service/Plans/NativeEntitlementFreeze.php),
 * the API refuses only billing and entitlement writes, before it changes
 * anything:
 *
 *   503 {"code":"billing_updating","retry_after":<30-300>,"message":"..."}
 *
 * with a Retry-After header. Checkout, plan changes, cancelling or resuming a
 * subscription, billing details, trials and Pro offers meet it; forms,
 * submissions and everything else keep working. It is no outage
 * (lib/sentry/apiFailure.js does not report it): whoever meets it is told that
 * billing is being updated and offered to try again, never shown an error.
 */

import { httpStatusOf } from './sentry/httpStatus.js'

export const BILLING_UPDATING_CODE = 'billing_updating'

/** One toast at a time, however many requests met the freeze. */
export const BILLING_UPDATING_TOAST_ID = 'billing-updating'

/** What `retry_after` is taken to be when the body names none. */
export const BILLING_UPDATING_DEFAULT_RETRY_AFTER_SECONDS = 60

/** The toast stays up a little longer than an ordinary one. */
export const BILLING_UPDATING_TOAST_DURATION_MS = 15000

function bodyOf(error) {
  const body = error?.data ?? error?.response?._data
  if (typeof body !== 'string') return body
  try {
    return JSON.parse(body)
  } catch {
    return null
  }
}

/**
 * The entitlement write freeze behind a failed request, or null when it is
 * anything else. Reads ofetch's FetchError (`statusCode`, `data`), its
 * `response` (`status`, `_data`), and an error that wraps one as its `cause`.
 *
 * @param {unknown} error
 * @returns {{ retryAfter: number } | null} `retryAfter` in seconds
 */
export function billingUpdating(error) {
  if (!error || typeof error !== 'object') return null

  const body = httpStatusOf(error) === 503 ? bodyOf(error) : null
  if (!body || typeof body !== 'object' || body.code !== BILLING_UPDATING_CODE) {
    return error.cause && error.cause !== error ? billingUpdating(error.cause) : null
  }

  const seconds = Number(body.retry_after)
  return {
    retryAfter: Number.isFinite(seconds) && seconds > 0
      ? Math.ceil(seconds)
      : BILLING_UPDATING_DEFAULT_RETRY_AFTER_SECONDS,
  }
}

/**
 * The toast that says so, for Nuxt UI's `useToast().add()`: calm (info, a
 * clock), localized through `t`, and with a "Try again" action when the caller
 * can repeat what it did. Its fixed id keeps it to one toast.
 *
 * @param {{ t: (key: string) => string, retry?: (() => unknown) | null }} options
 */
export function billingUpdatingToast({ t, retry = null }) {
  const toast = {
    id: BILLING_UPDATING_TOAST_ID,
    icon: 'i-heroicons-clock',
    color: 'info',
    title: t('billing_updating.title'),
    description: t('billing_updating.description'),
    duration: BILLING_UPDATING_TOAST_DURATION_MS,
    closeIcon: 'i-heroicons-x-mark-20-solid',
  }
  if (typeof retry === 'function') {
    toast.actions = [{
      label: t('billing_updating.retry'),
      icon: 'i-heroicons-arrow-path',
      onClick: () => { retry() },
    }]
  }
  return toast
}
