import { useQueryClient } from '@tanstack/vue-query'
import { isPostAuthLandingUrl } from '~/lib/auth/post-auth-destination'
import { normalizeSignupRef } from '~/lib/auth/signup-ref'
import { decodeJwtPayload } from '~/lib/auth/jwt'
import { isImpersonatedSession, phoneGateRedirect } from '~/lib/auth/phone-gate'
import { isHydrationSignOut, reportHydrationSignOut } from '~/lib/auth/hydration-sign-out'

export default defineNuxtRouteMiddleware((to) => {
  const { isAuthenticated, isLocalActorMode } = useCurrentActor()

  if (isLocalActorMode.value) {
    return
  }

  if (!isAuthenticated.value) {
    // A page the server rendered signed in should never land here while it
    // hydrates. Say so, with the cookie names the browser could see.
    if (import.meta.client) {
      const nuxtApp = useNuxtApp()
      if (isHydrationSignOut({
        isHydrating: nuxtApp.isHydrating,
        serverRendered: nuxtApp.payload?.serverRendered,
        serverUser: useQueryClient().getQueryData(['user']),
      })) {
        void reportHydrationSignOut({
          route: to.name,
          cookieString: document.cookie,
          embedded: window.top !== window.self,
        })
      }
    }
    // Only remember a page that is worth being returned to. Writing
    // unconditionally is how a lapsed session on the personal template shelf
    // turned the next sign-in into a trip back to the shelf; and because the
    // cookie has no expiry, clearing it here matters as much as setting it —
    // otherwise a stale destination outlives the session it belonged to.
    useCookie("intended_url").value = isPostAuthLandingUrl(to.fullPath)
      ? to.fullPath
      : null
    // A marketing CTA ref (e.g. /welcome → /forms/create?ref=…) survives the
    // detour through login, so a signup from there is still attributed.
    const signupRef = normalizeSignupRef(to.query?.ref)
    return navigateTo(signupRef ? { name: "login", query: { ref: signupRef } } : { name: "login" })
  }

  // Formy: an account created while a mobile number is required is held at
  // the phone step until it gives one (`needs_phone` on GET /user). The page
  // asked for rides along as `next`, so the step can continue there.
  const authStore = useAuthStore()
  const redirect = phoneGateRedirect({
    to,
    user: useQueryClient().getQueryData(['user']),
    impersonating: isImpersonatedSession({
      adminToken: authStore.admin_token,
      claims: decodeJwtPayload(authStore.token),
    }),
  })
  // A build without the step's page has nowhere to hold anyone, and a
  // redirect to a missing route would break every page instead.
  if (redirect && useRouter().hasRoute(redirect.name)) {
    return navigateTo(redirect, { replace: true })
  }
})
