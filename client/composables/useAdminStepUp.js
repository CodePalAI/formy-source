import { startAuthentication, startRegistration } from '@simplewebauthn/browser'
import { evidenceApi } from '~/api/evidence'

// Validation codes from security-key registration that have their own message.
export const SECURITY_KEY_ERRORS = ['two_factor_required', 'password_incorrect', 'invalid_challenge', 'invalid_attestation']

function normalizeWebAuthnError(error) {
  if (error?.i18nKey) return error
  const name = error?.name || ''
  const data = error?.response?.data || error?.data || {}
  const status = error?.response?.status || error?.status
  const code = data.code || error?.code
  const message = data.message || error?.message || ''
  const validationCode = Object.values(data.errors || {}).flat()[0]
  const keyed = (i18nKey) => Object.assign(new Error(i18nKey), {
    i18nKey,
    code,
    status,
    checks: data.checks,
    notBefore: data.not_before,
  })
  if (SECURITY_KEY_ERRORS.includes(validationCode)) return keyed(`admin.signing_service.security_keys.errors.${validationCode}`)
  if (code === 'no_security_key' || code === 'security_key_required') return keyed('admin.signing_service.step_up.errors.no_key')
  if (code === 'step_up_required' || code === 'step_up_expired') return keyed('admin.signing_service.step_up.errors.restart')
  if (code === 'too_many_attempts' || status === 429) return keyed('admin.signing_service.step_up.errors.too_many_attempts')
  if (code === 'plane_unreachable' || status === 503) return keyed('admin.signing_service.step_up.errors.plane_unreachable')
  if (code === 'security_key_cooling_off') return keyed('admin.signing_service.step_up.errors.security_key_cooling_off')
  if (code === 'operator_required') return keyed('admin.signing_service.step_up.errors.operator_required')
  // Other validation errors keep their own message; they are not readiness failures.
  if (code === 'not_ready' || (status === 422 && !data.errors)) return keyed('admin.signing_service.step_up.errors.not_ready')
  if (code === 'change_delayed' || status === 409) return keyed('admin.signing_service.step_up.errors.change_delayed')
  if (name === 'NotAllowedError' || code === 'not_allowed') return keyed('admin.signing_service.step_up.errors.cancelled')
  if (name === 'AbortError') return keyed('admin.signing_service.step_up.errors.cancelled')
  if (name === 'TimeoutError' || /timeout/i.test(message)) return keyed('admin.signing_service.step_up.errors.timeout')
  return error
}

export function useAdminStepUp() {
  function stepUp(purpose, payload) {
    return evidenceApi.admin.stepUpOptions({ purpose, payload })
      .then((challenge) => startAuthentication({ optionsJSON: challenge.options })
        .then((credential) => evidenceApi.admin.stepUpVerify({
          challenge_id: challenge.challenge_id,
          credential,
        })))
      .then((verified) => verified.step_up_id)
      .catch((error) => { throw normalizeWebAuthnError(error) })
  }

  function withStepUp(purpose, payload, action) {
    const stablePayload = { ...(payload || {}) }
    return stepUp(purpose, stablePayload)
      .then((stepUpId) => action({ ...stablePayload, step_up_id: stepUpId }))
      .catch((error) => { throw normalizeWebAuthnError(error) })
  }

  // A second key needs a step-up with a key the user already has.
  function registrationOptions(password) {
    return evidenceApi.admin.securityKeyOptions({ password })
      .catch((error) => {
        const data = error?.response?.data || error?.data || {}
        if (data.code !== 'step_up_required' || data.purpose !== 'security_key.add') throw error
        return stepUp('security_key.add', {})
          .then((stepUpId) => evidenceApi.admin.securityKeyOptions({ password, step_up_id: stepUpId }))
      })
  }

  function registerSecurityKey({ name, password }) {
    return registrationOptions(password)
      .then((challenge) => startRegistration({ optionsJSON: challenge.options })
        .then((credential) => evidenceApi.admin.registerSecurityKey({
          challenge_id: challenge.challenge_id,
          name,
          credential,
        })))
      .catch((error) => { throw normalizeWebAuthnError(error) })
  }

  return { stepUp, withStepUp, registerSecurityKey, normalizeWebAuthnError }
}
