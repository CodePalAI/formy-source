import { useQueryClient } from '@tanstack/vue-query'
import {
  DEFAULT_ENTRY_MARKER,
  DEFAULT_ENTRY_QUERY,
  resolveDefaultAuthenticatedDestination,
} from '~/lib/auth/default-entry'

/**
 * Resolves the "where should this account start?" marker.
 *
 * Two callers cannot answer that question themselves. The server redirect from
 * `/` sees an auth cookie and nothing else — asking the API about the account
 * on every root request would put a network hop in front of the fastest page in
 * the app. And the login response carries a token but no user record, so the
 * client is equally blind at the moment it has to navigate.
 *
 * Both send the question here instead, as `/home?entry=default`. By the time
 * this runs, `01.check-auth.global.js` has already awaited the user query, so
 * the answer is known rather than guessed. The marker is stripped on every path
 * out, so it never survives into a shareable URL, a back button, or a loop.
 *
 * Honoured only on the dashboard route. Elsewhere it is stripped and ignored:
 * an `?entry=default` appended to an arbitrary URL should not be a way to make
 * the app navigate somewhere.
 */
export default defineNuxtRouteMiddleware((to) => {
  if (to.query[DEFAULT_ENTRY_QUERY] !== DEFAULT_ENTRY_MARKER) return

  const query = { ...to.query }
  delete query[DEFAULT_ENTRY_QUERY]
  const withoutMarker = { path: to.path, query, hash: to.hash }

  if (to.name !== 'home') {
    return navigateTo(withoutMarker, { replace: true })
  }

  const { isAuthenticated, isLocalActorMode } = useCurrentActor()

  // An unauthenticated arrival is `middleware/auth.js`'s business; all this can
  // usefully do is take the marker back off the URL it is about to remember.
  if (!isAuthenticated.value && !isLocalActorMode.value) {
    return navigateTo(withoutMarker, { replace: true })
  }

  const cachedUser = useQueryClient().getQueryData(['user'])
  const hasForms = typeof cachedUser?.has_forms === 'boolean' ? cachedUser.has_forms : null
  const destination = resolveDefaultAuthenticatedDestination({ hasForms })

  if (destination.name === 'home') {
    return navigateTo(withoutMarker, { replace: true })
  }

  return navigateTo(destination, { replace: true })
})
