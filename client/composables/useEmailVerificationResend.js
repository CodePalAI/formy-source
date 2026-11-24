import { computed, readonly, ref } from 'vue'
import { authApi } from '~/api/auth'

// The controller throttles this endpoint at 6/min, so this is the wait when a
// response does not name one.
const DEFAULT_COOLDOWN_SECONDS = 60

/**
 * One cooldown for the whole tab, not one per component.
 *
 * The throttle the API applies is per account, so it does not care which
 * button was pressed. Keeping the countdown module-level is what makes that
 * true on this side too: resending from a toast and then from the banner used
 * to look like two independent buttons and produce one silent 429. Now the
 * second one is already counting down when you find it.
 */
const cooldownRemaining = ref(0)
const inFlight = ref(false)
let cooldownTimer = null

function stopCooldown() {
  if (!cooldownTimer) return
  clearInterval(cooldownTimer)
  cooldownTimer = null
}

function startCooldown(seconds) {
  const safeSeconds = Math.max(1, Math.min(Math.round(seconds) || 0, 3600))
  stopCooldown()
  cooldownRemaining.value = safeSeconds
  cooldownTimer = setInterval(() => {
    cooldownRemaining.value -= 1
    if (cooldownRemaining.value > 0) return
    cooldownRemaining.value = 0
    stopCooldown()
  }, 1000)
}

/**
 * Read the wait from the standard `Retry-After` header.
 *
 * Accepts both encodings the spec allows — a delay in seconds and an HTTP
 * date — because which one arrives depends on the proxy in front of the API
 * rather than on anything this client controls.
 */
function resolveRetryAfter(err) {
  const retryAfter = err?.response?.headers?.get?.('retry-after')
  if (retryAfter == null || retryAfter === '') return DEFAULT_COOLDOWN_SECONDS

  const asSeconds = Number(retryAfter)
  if (Number.isFinite(asSeconds) && asSeconds > 0) return asSeconds

  const asDate = Date.parse(retryAfter)
  if (!Number.isNaN(asDate)) return Math.max(1, Math.ceil((asDate - Date.now()) / 1000))

  return DEFAULT_COOLDOWN_SECONDS
}

function isRateLimitError(err) {
  return (err?.status ?? err?.statusCode ?? err?.response?.status) === 429
}

function translate(key) {
  const i18n = useNuxtApp().$i18n
  return typeof i18n?.t === 'function' ? i18n.t(key) : key
}

/**
 * Send the verification email again, from anywhere that offers to.
 *
 * Resolves to whether it was actually sent. Callers get a boolean rather than
 * a rejection because a refusal is an ordinary outcome here — already
 * verified, too many attempts — and each one has already been explained to the
 * person through an alert.
 *
 * `source` is recorded by the API so these populations can be told apart in
 * delivery logs. It has to be a value the endpoint's allowlist accepts;
 * anything else is rejected outright rather than filed as unknown.
 */
export function requestVerificationEmail(email, source) {
  if (!email || inFlight.value || cooldownRemaining.value > 0) return Promise.resolve(false)

  inFlight.value = true
  return authApi.emailVerification
    .resend(email, source)
    .then(() => {
      useAlert().success(translate('account_verification.resend.success'))
      // A successful send starts the same wait as a refused one, because the
      // next attempt is throttled either way and a button that looks ready
      // but is not is worse than one that says how long it will be.
      startCooldown(DEFAULT_COOLDOWN_SECONDS)
      return true
    })
    .catch((err) => {
      if (isRateLimitError(err)) {
        startCooldown(resolveRetryAfter(err))
        useAlert().error(translate('account_verification.resend.rate_limited_description'))
        return false
      }

      useAlert().error(
        err?.data?.errors?.email?.[0]
          || err?.data?.status
          || translate('account_verification.resend.error'),
      )
      return false
    })
    .finally(() => {
      inFlight.value = false
    })
}

/** Reactive view of the shared cooldown, for a component that offers a resend. */
export function useEmailVerificationResend(source) {
  const isRateLimited = computed(() => cooldownRemaining.value > 0)

  /** "1:05" over a minute, "45s" under it. */
  const countdownLabel = computed(() => {
    const total = cooldownRemaining.value
    if (total >= 60) return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
    return `${total}s`
  })

  return {
    resend: email => requestVerificationEmail(email, source),
    resending: readonly(inFlight),
    isRateLimited,
    canResend: computed(() => !inFlight.value && cooldownRemaining.value <= 0),
    countdownLabel,
  }
}
