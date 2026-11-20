import { requestVerificationEmail } from '~/composables/useEmailVerificationResend'

const EMAIL_VERIFICATION_TYPE = 'email_verification_required'
const CODE_PUBLISH_FORMS = 'publish_forms'
const NOTICE_DEDUPE_MS = 1500

let lastNoticeKey = ''
let lastNoticeAt = 0

function getI18nT() {
  const i18n = useNuxtApp().$i18n
  return typeof i18n?.t === 'function'
    ? i18n.t.bind(i18n)
    : (key) => key
}

function shouldSkipNotice(payload) {
  const key = `${payload?.type || EMAIL_VERIFICATION_TYPE}:${payload?.code || 'unknown'}`
  const now = Date.now()
  if (key === lastNoticeKey && now - lastNoticeAt < NOTICE_DEDUPE_MS) {
    return true
  }
  lastNoticeKey = key
  lastNoticeAt = now
  return false
}

export function extractEmailVerificationPayload(err) {
  if (!err || typeof err !== 'object') return null

  const candidates = [err.data, err.response?._data, err.response?.data, err]
  for (const candidate of candidates) {
    if (candidate && typeof candidate === 'object' && candidate.type === EMAIL_VERIFICATION_TYPE && candidate.code) {
      return candidate
    }
  }
  return null
}

export function isEmailVerificationRequiredError(err) {
  return extractEmailVerificationPayload(err) !== null
}

export function extractEmailVerificationWarning(response) {
  if (!response || typeof response !== 'object') return null
  const warning = response.email_verification_warning
  if (warning && typeof warning === 'object' && warning.type === EMAIL_VERIFICATION_TYPE && warning.code) {
    return warning
  }
  return null
}

export function showEmailVerificationNotice(payload, options = {}) {
  if (import.meta.server) return
  if (shouldSkipNotice(payload)) return

  const t = getI18nT()
  // Every "verify your email" nudge carries a one-tap resend so the user never
  // has to hunt for the original email or dig through the dashboard banner.
  const email = useAuthStore()?.user?.email
  const actions = email
    ? [{
        label: t('account_verification.resend.cta'),
        onClick: () => { resendVerificationEmail() },
      }]
    : undefined

  // `titleKey` lets a caller outside component setup (a composable's
  // callback) name its title without holding its own `t`.
  const { titleKey, ...alertOptions } = options
  useAlert().warning(
    payload?.message || t('account_verification.publish_forms.description'),
    12000,
    {
      title: alertOptions.title || t(titleKey || 'account_verification.publish_forms.title'),
      ...(actions ? { actions } : {}),
      ...alertOptions,
    }
  )
}

// Fire-and-forget resend for the signed-in user, wired straight into a toast
// action or a button @click. Shares the tab-wide cooldown with every other
// resend control, so pressing this and then the banner is one throttled
// request that says so rather than two that look independent.
export function resendVerificationEmail() {
  const email = useAuthStore()?.user?.email
  if (!email) return Promise.resolve(false)
  return requestVerificationEmail(email, 'publish_gate')
}

// Draft forms have two very different causes: the owner deliberately kept the
// form private, or (for brand-new accounts) their email isn't verified yet and
// publishing is soft-gated. Unverified owners must hear the real blocker —
// "verify your email" — instead of the generic "flip the status in the editor"
// copy, which would just send them in circles. Callers pass the reactive user
// (from useAuth().user()) so this stays correct regardless of store hydration.
export function showDraftPublishWarning(user, draftMessageKey = 'dashboard.form_card.draft_warning') {
  if (user && !user.email_verified_at) {
    showEmailVerificationNotice({ type: EMAIL_VERIFICATION_TYPE, code: CODE_PUBLISH_FORMS })
    return
  }

  const t = getI18nT()
  useAlert().warning(t(draftMessageKey))
}

export function handleEmailVerificationError(err, fallback) {
  const payload = extractEmailVerificationPayload(err)
  if (payload) {
    showEmailVerificationNotice(payload)
    return true
  }
  if (typeof fallback === 'function') {
    fallback(err)
  }
  return false
}

export function handleEmailVerificationWarning(response) {
  const warning = extractEmailVerificationWarning(response)
  if (!warning) return false

  const t = getI18nT()
  showEmailVerificationNotice(warning, {
    title: t('account_verification.publish_forms.saved_as_draft_title'),
  })
  return true
}

export function useEmailVerificationRequired() {
  return {
    extractEmailVerificationPayload,
    extractEmailVerificationWarning,
    isEmailVerificationRequiredError,
    handleEmailVerificationError,
    handleEmailVerificationWarning,
    showEmailVerificationNotice,
    showDraftPublishWarning,
    resendVerificationEmail,
  }
}