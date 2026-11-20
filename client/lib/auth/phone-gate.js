import { PHONE_STEP_ROUTE_NAME, needsPhoneGate, phoneStepLocation } from './phone-step'

/**
 * Where a signed-in visitor must go instead of `to`, or null to let them pass.
 *
 * An account created while a mobile number is required is held at the phone
 * step until it gives one; signing out is the only other way out. The step
 * itself is never redirected to itself, and staff looking at an account
 * through impersonation are never held: the number, and the WhatsApp notice
 * under it, are for the account holder alone.
 */
export function phoneGateRedirect({ to, user, impersonating = false, localActor = false }) {
  if (localActor || impersonating || !needsPhoneGate(user)) return null
  if (to?.name === PHONE_STEP_ROUTE_NAME) return null

  return phoneStepLocation(to?.fullPath)
}

/** Whether this session is staff acting as the account, by the stored admin token or the token's own claims. */
export function isImpersonatedSession({ adminToken = null, claims = null } = {}) {
  return Boolean(adminToken)
    || claims?.impersonating === true
    || claims?.admin_impersonating === true
    || (claims?.impersonator_id !== null && claims?.impersonator_id !== undefined)
}
