import { isNavigationFailure, NavigationFailureType } from 'vue-router'
import { resolvePostAuthDestination } from '~/lib/auth/post-auth-destination'
import { WindowMessageTypes, useWindowMessage } from '~/composables/useWindowMessage'

const HOME_PATH = '/home'

export function usePostAuthNavigation() {
  const router = useRouter()
  const intendedUrlCookie = useCookie('intended_url')
  const afterLoginMessage = useWindowMessage(WindowMessageTypes.AFTER_LOGIN)

  /**
   * Leave the SPA and load the destination from scratch.
   *
   * The router is the fast path, not a guarantee. `router.replace()` rejects
   * when the destination's route chunk cannot be fetched (the normal outcome of
   * signing in on a tab that was opened before the last deploy) or when a
   * navigation guard throws, and it *resolves with a failure* when the
   * navigation was aborted or was a no-op. None of those move the user, and the
   * token is already stored by the time they happen — which is how a
   * successfully signed-in user ended up parked on /login looking at the
   * sign-in form, with the next attempt rejected by the API as "already
   * authenticated" because the token from the first one was on the request.
   *
   * A document navigation has none of those failure modes: it re-downloads the
   * app and arrives with the token already in the cookie jar. `reloadNuxtApp()`
   * rather than a raw `location` assignment because it records the path it
   * reloaded to, so a destination that keeps bouncing cannot become a reload
   * loop.
   */
  function hardNavigate(destination) {
    if (!import.meta.client) return false

    let path = HOME_PATH
    try {
      path = router.resolve(destination).href
    } catch {
      // An unresolvable destination is precisely the case where the user still
      // has to end up somewhere signed-in rather than nowhere.
    }

    try {
      reloadNuxtApp({ path })
    } catch {
      return false
    }

    return true
  }

  function navigateAfterAuth({
    isQuick = false,
    isSetup = false,
    isInvited = false,
    isNewUser = false,
    template = null,
    templateRef = null,
    checkoutPlan = null,
    checkoutYearly = null,
  } = {}) {
    if (isQuick) {
      return afterLoginMessage.send(null)
    }

    const destination = resolvePostAuthDestination({
      isQuick,
      isSetup,
      isInvited,
      isNewUser,
      intendedUrl: intendedUrlCookie.value,
      template,
      templateRef,
      checkoutPlan,
      checkoutYearly,
    })

    if (!destination) {
      return Promise.resolve(false)
    }

    intendedUrlCookie.value = null

    // Deliberately never rejects: no caller can do anything useful with a
    // post-auth navigation failure, and every one of them is recoverable by
    // reloading onto the destination.
    return Promise.resolve()
      .then(() => router.replace(destination))
      .then((failure) => {
        if (!failure) return true

        // `cancelled` means a newer navigation superseded this one, so the user
        // is already on their way somewhere else; reloading would clobber it.
        if (isNavigationFailure(failure, NavigationFailureType.cancelled)) {
          return false
        }

        return hardNavigate(destination)
      })
      .catch(() => hardNavigate(destination))
  }

  return { navigateAfterAuth }
}
