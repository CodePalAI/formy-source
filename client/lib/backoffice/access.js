import { authApi } from '~/api/auth'
import { EXPECTED_DENIAL } from '~/lib/sentry/httpStatus'

const USER_QUERY_KEY = ['user']

/**
 * Resolve the signed-in user for the admin backoffice guards.
 *
 * `01.check-auth.global.js` normally primes `['user']` before route middleware
 * runs, but it deliberately swallows bootstrap failures (transient 5xx, aborted
 * SSR request, offline blip) and returns early. The guards used to read the
 * cache through `useQuery()` and immediately `throw createError(403)` whenever
 * the cache happened to be cold — which rendered a Forbidden page to a real
 * admin who only needed a retry.
 *
 * Reading through `getQueryData` + `ensureQueryData` avoids that: it never
 * creates a `QueryObserver` (route middleware has no effect scope, so every
 * navigation used to leak one that was never unsubscribed) and it awaits a
 * single in-flight fetch instead of guessing.
 *
 * Returns `null` when the user genuinely cannot be resolved. Callers should
 * treat that as "unknown", not as "not an admin" — the API enforces the real
 * authorization on every `/admin/*` endpoint.
 */
export async function resolveBackofficeUser(queryClient, nuxtApp) {
  const cached = queryClient.getQueryData(USER_QUERY_KEY)
  if (cached) return cached

  try {
    const user = await queryClient.ensureQueryData({
      queryKey: USER_QUERY_KEY,
      // Nuxt context is lost across `await`, and `authApi` reaches for the auth
      // store to attach the bearer token, so the request has to run inside it.
      queryFn: () => nuxtApp.runWithContext(() => authApi.user.get()),
    })
    return user || null
  } catch {
    return null
  }
}

/**
 * The console tab a moderator can actually open. Kept next to the guard so the
 * redirect below and the tab list cannot drift apart.
 */
export const MODERATOR_HOME = '/admin/lookup'

/**
 * Shared body for the `admin` and `moderator` route guards.
 *
 * `role` is the boolean flag on the user resource; `statusCode` is what to throw
 * when the visitor is signed in but lacks the role (403 for the backoffice, 404
 * for the moderator lookup tool so its existence stays unadvertised).
 */
export async function guardBackofficeRoute(to, { role, statusCode, queryClient, nuxtApp, isAuthenticated }) {
  if (!isAuthenticated) {
    // Same convention as `middleware/auth.js`: remember where they were headed
    // so the post-login redirect lands back on the admin tab they clicked.
    useCookie('intended_url').value = to.fullPath
    return navigateTo({ name: 'login' })
  }

  const user = await resolveBackofficeUser(queryClient, nuxtApp)

  // Unknown identity (bootstrap failed) is not a denial: let the page render so
  // its own query surfaces a retryable error instead of a dead-end error page.
  if (!user) return

  if (!user[role]) {
    // A moderator following /admin — from a bookmark, the sidebar, or the
    // post-login redirect — used to be met by a Forbidden page as their entire
    // landing experience, even though the console does have a tab for them.
    // Send them there instead of dead-ending on an error they cannot act on.
    //
    // `runWithContext` is not optional: this runs after the `await` above, and
    // `navigateTo` needs the Nuxt instance to reach the router. Without it the
    // SSR render of /admin throws and the moderator gets a 500 page instead of
    // the redirect.
    if (role === 'admin' && user.moderator && to.path !== MODERATOR_HOME) {
      return nuxtApp.runWithContext(() => navigateTo(MODERATOR_HOME, { replace: true }))
    }

    throw createError({
      statusCode,
      statusMessage: statusCode === 404 ? 'Not found' : 'Forbidden',
      // This denial is the guard working, not failing. Without the marker it
      // reaches Sentry as `Error: Forbidden` pointing at this line, which reads
      // like a crash in the guard. See lib/sentry/httpStatus.js.
      data: EXPECTED_DENIAL,
    })
  }
}

/**
 * What the signed-in operator is allowed to do inside the console.
 *
 * Both the tab bar and the lookup tool used to re-derive this from
 * `user.admin` / `user.moderator` inline, which is how a moderator ended up
 * being offered controls that only an admin's token can satisfy. Deriving both
 * from one place means "who sees what" is a single, testable rule.
 *
 * `user` may legitimately be `null` while the auth query is in flight — treat
 * that as "no capabilities yet" rather than as a denial; the API is the real
 * gate on every request.
 */
export function backofficeCapabilities(user) {
  const isAdmin = Boolean(user?.admin)
  // The API grants moderators to admins implicitly (`getModeratorAttribute`
  // returns true for admins), but the serialized user does not always carry
  // the flag, so mirror the same rule here.
  const isModerator = Boolean(user?.moderator) || isAdmin

  return {
    isAdmin,
    isModerator,
    // Global backoffice lists and the audit trail.
    canViewBackoffice: isAdmin,
    // The support desk: per-user lookup plus the `/moderator/*` actions.
    canLookupUsers: isModerator,
    canRunSupportActions: isModerator,
    // Deep links that land on an admin-only tab. Offering them to a moderator
    // produces a permission error on arrival, so they are hidden instead.
    canFollowAdminLinks: isAdmin,
  }
}
