import { START_LOCATION } from 'vue-router'
import { isCredentialPath } from '~/lib/privacy/credential-routes.js'

/*
 * A page whose URL carries a bearer credential (signing, password reset,
 * signed-copy links...) never shares a browser document with third-party
 * scripts.
 *
 * Once the Meta pixel, a chat widget or a tag container has loaded, it watches
 * URL changes on its own: the pixel's history tracking and a widget's page
 * reporting fire on pushState/popstate before any router guard or consent
 * update can run. Hiding the widget or revoking consent after a client-side
 * navigation is therefore too late. Moving between a credential route and any
 * other route, in either direction, is a full document load instead, and the
 * individual plugins decline to load those scripts on the credential page.
 *
 * Leaving in the other direction is a full load too, so a document that loads
 * those scripts never has a credential URL in its own history for a later
 * back navigation to reach.
 */
export default defineNuxtPlugin(() => {
  const router = useRouter()

  router.beforeEach((to, from) => {
    // The initial navigation is already a fresh document load.
    if (from === START_LOCATION) return
    if (isCredentialPath(to.fullPath) === isCredentialPath(from.fullPath)) return

    window.location.assign(router.resolve(to.fullPath).href)
    return false
  })
})
