import { watch } from 'vue'
import { decodeJwtPayload } from '../auth/jwt.js'

const ANONYMOUS = Symbol('anonymous visitor')

/**
 * Keeps the Sentry user in step with the signed-in account.
 *
 * Three outcomes, decided synchronously so the next event already carries the
 * right one:
 * - a confirmed account: `{ id: '<account id>' }`;
 * - no credentials at all (a respondent, a signed-out visitor): whatever
 *   `anonymousUser()` returns, a random per-visit id in the browser (see
 *   lib/sentry/anonymousVisitor.js);
 * - anything in between (a token whose user is still loading, an account
 *   switch, impersonation, local fixtures): no user, so neither a customer
 *   nor an anonymous visit is credited with it.
 */
export function watchSentryUser({ actor, auth, setUser, anonymousUser = () => null }) {
  return watch(
    () => {
      if (actor.isLocalActorMode.value || auth.isImpersonating) return null
      if (!actor.isAuthenticated.value) return ANONYMOUS
      const id = actor.user.value?.id == null ? null : String(actor.user.value.id)
      const claims = decodeJwtPayload(actor.token.value)
      // Detect a stale user/token pair during login or account switching.
      // This is a consistency check, not authentication or authorization.
      if (!id || !/^[1-9]\d*$/.test(id) || String(claims?.sub) !== id
        || claims?.impersonating || claims?.admin_impersonating) return null
      return id
    },
    id => setUser(id === ANONYMOUS ? anonymousUser() : id ? { id } : null),
    { immediate: true, flush: 'sync' },
  )
}
