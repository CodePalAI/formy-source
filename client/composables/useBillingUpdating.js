import {
  BILLING_UPDATING_TOAST_ID,
  billingUpdating,
  billingUpdatingToast,
} from '~/lib/billing-updating.js'

/**
 * Tells whoever met the entitlement write freeze that billing is being
 * updated (lib/billing-updating.js), with a "Try again" that repeats what they
 * did. `notify` returns whether the error was that, so a caller shows its own
 * error only for anything else:
 *
 *   .catch((error) => {
 *     if (notifyBillingUpdating(error, { retry: () => cancel(reason) })) return
 *     alert.error(...)
 *   })
 *
 * Call it during setup; `notify` may then run from any callback.
 */
export function useBillingUpdating() {
  const { t } = useI18n()

  function notify(error, { retry = null } = {}) {
    if (!billingUpdating(error)) return false

    // Asked for here, as useAlert does, so mounting a caller needs no toaster.
    const toast = useToast()
    const body = billingUpdatingToast({ t, retry })
    const shown = toast.toasts.value.some((item) => item.id === BILLING_UPDATING_TOAST_ID && item.open !== false)
    if (shown) {
      toast.update(BILLING_UPDATING_TOAST_ID, body)
    } else {
      // One closing (or closed) under the same id would otherwise stand beside the new one.
      toast.toasts.value = toast.toasts.value.filter((item) => item.id !== BILLING_UPDATING_TOAST_ID)
      toast.add(body)
    }
    return true
  }

  return { notify, billingUpdating }
}
