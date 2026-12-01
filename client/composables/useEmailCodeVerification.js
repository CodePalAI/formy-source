import { ref } from 'vue'
import { authApi } from '~/api/auth'
import { useAuth } from '~/composables/query/useAuth'

/**
 * Verify the signed-in address with a six-digit code typed on the page the
 * author is already on, instead of a link that sends them to their inbox and
 * back. Used wherever publishing stops at the email-verification gate: the
 * editor's publish button and the form page's publish dialog.
 *
 * The API reads the address off the session, so none of these calls can be
 * aimed at another inbox.
 */
export function extractVerificationErrorMessage(error, fallback) {
  const payload = error?.data || error?.response?._data || error?.response?.data
  const validationMessage = payload?.errors
    ? Object.values(payload.errors).flat().find((message) => typeof message === 'string')
    : null
  return validationMessage || payload?.message || payload?.status || error?.message || fallback
}

export function useEmailCodeVerification() {
  const { t } = useI18n()
  // Taken here, in setup: vue-query's client cannot be looked up from inside
  // the promise callbacks below.
  const auth = useAuth()
  const code = ref('')
  const codeError = ref('')
  const notice = ref(null)
  const isConfirming = ref(false)
  const isResending = ref(false)
  const isRequesting = ref(false)

  function reset() {
    code.value = ''
    codeError.value = ''
    notice.value = null
  }

  // Fired as the step opens, so the mail is already travelling while the
  // author reads the sentence telling them to expect it. A rejection is
  // deliberately silent: the usual one is the resend cooldown, which only means
  // a code is already on its way, and the step has a visible resend button for
  // everything else.
  function requestCode() {
    if (isRequesting.value) return Promise.resolve()
    isRequesting.value = true
    return authApi.emailVerification.requestCode({ keepLive: true })
      .catch(() => {})
      .finally(() => { isRequesting.value = false })
  }

  // Resolves true once the address is verified. Refreshing the cached user
  // afterwards is bookkeeping: its failure must not read as a failed code, or
  // the author would be told to retype a code that already worked.
  function confirm() {
    // A pasted code often carries a space or a dash ("123 456"); the digits
    // are what count.
    const value = String(code.value || '').replace(/[\s-]/g, '')
    if (!value || isConfirming.value) return Promise.resolve(false)
    codeError.value = ''
    notice.value = null
    isConfirming.value = true
    return authApi.emailVerification.confirmCode(value)
      .then(() => auth.invalidateUser().catch(() => {}))
      .then(() => true)
      .catch((error) => {
        codeError.value = extractVerificationErrorMessage(error, t('forms.show.publish_dialog.code_error'))
        return false
      })
      .finally(() => { isConfirming.value = false })
  }

  // Sends a code, not the signed link: the step asks for a code, so anything
  // else would answer a question nobody asked.
  function resend() {
    isResending.value = true
    notice.value = null
    codeError.value = ''
    return authApi.emailVerification.requestCode().then(() => {
      notice.value = {
        color: 'success',
        icon: 'i-heroicons-check-circle',
        title: t('forms.show.publish_dialog.resend_success_title'),
        description: t('forms.show.publish_dialog.resend_success_description'),
      }
    }).catch((error) => {
      notice.value = {
        color: 'error',
        icon: 'i-heroicons-exclamation-triangle',
        title: t('forms.show.publish_dialog.resend_error_title'),
        description: extractVerificationErrorMessage(error, t('account_verification.resend.error')),
      }
    }).finally(() => {
      isResending.value = false
    })
  }

  return { code, codeError, notice, isConfirming, isResending, isRequesting, reset, requestCode, confirm, resend }
}
