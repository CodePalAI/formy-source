import { onBeforeUnmount } from 'vue'
import { useAlert } from '~/composables/useAlert'

/**
 * One validation toast at a time: each new one replaces the last. A
 * respondent who taps "next" or "submit" again would otherwise collect a stack
 * of 10-second toasts, which on a phone covers the very fields and buttons
 * they need to fix it.
 *
 * Without an `alert`, it is resolved on first use, so the form manager can
 * hold a slot even where it runs outside a component.
 */
export function createFormValidationToast(alert = null) {
  let toastId = null

  const clear = () => {
    if (toastId !== null) {
      alert.remove(toastId)
      toastId = null
    }
  }

  const replaceWith = (add) => {
    clear()
    alert ??= useAlert()
    const toast = add(alert)
    toastId = toast?.id ?? null
    return toast
  }

  return {
    show: (...args) => replaceWith(current => current.formValidationError(...args)),
    showError: (...args) => replaceWith(current => current.error(...args)),
    clear,
  }
}

export function useFormValidationToast() {
  const toast = createFormValidationToast(useAlert())
  onBeforeUnmount(toast.clear)
  return toast
}
