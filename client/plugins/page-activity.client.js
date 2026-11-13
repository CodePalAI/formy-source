/**
 * The page heartbeat: tells the server which page this signed-in tab is on.
 *
 * Feeds the admin users console's "current page" and recent page history
 * (`PageActivity` in the API). Admin-only on the reading side, first-party on
 * the writing side: it goes to our own API, sets no cookie and stores nothing
 * in the browser, so it runs for every signed-in account whatever its cookie
 * choice. It sends the route pattern only (`/forms/[slug]/edit`), never the
 * address.
 *
 * Never sent:
 *  - for a signed-out visitor, or in the self-hosted local-actor mode;
 *  - while staff are impersonating an account: an operator reading someone's
 *    account must not become that person's history (the API drops it too);
 *  - from an embedded form (somebody else's respondent) or from automation;
 *  - on the MCP authorization pages, which keep all telemetry off.
 *
 * Light by design: once when a page settles, then once a minute while the tab
 * is visible. A hidden tab goes quiet, and the console stops calling it current
 * after five minutes. Unlike the presence ping it is not evidence of a person at
 * the keyboard and never moves "last seen". Every failure is silent.
 */

import { authApi } from '~/api/auth'
import { decodeJwtPayload } from '~/lib/auth/jwt.js'
import { mcpTelemetryBlocked } from '~/lib/mcp/privacy.js'
import { newTabId, pageActivityPayload } from '~/lib/activity/page-pattern.js'

const BEAT_INTERVAL_MS = 60_000

/** Let redirects and quick hops finish, so only the page they land on is sent. */
const SETTLE_MS = 1_000

export default defineNuxtPlugin((nuxtApp) => {
  if (useIsIframe()) return
  if (navigator?.webdriver) return

  const router = useRouter()
  const actor = useCurrentActor()
  const authStore = useAuthStore()
  const tab = newTabId()

  let lastPath = null
  let lastSentAt = 0
  let interval = null
  let settle = null

  const eligible = () => {
    // A pending beat can outlive its page (the Nuxt test environment never
    // unmounts the app before it is torn down): no document, no tab to report.
    if (typeof document === 'undefined') return false
    if (document.visibilityState !== 'visible') return false
    if (mcpTelemetryBlocked()) return false
    if (actor.isLocalActorMode?.value) return false
    const token = actor.token?.value
    if (!actor.isAuthenticated?.value || !token || !actor.user?.value?.id) return false
    if (authStore.isImpersonating) return false
    const claims = decodeJwtPayload(token)
    return !(claims?.impersonating || claims?.admin_impersonating || claims?.impersonator_id != null)
  }

  const beat = (force = false) => {
    if (!eligible()) return
    const payload = pageActivityPayload(router.currentRoute.value, tab)
    if (!payload) return
    // The interval and a navigation can land together; one call covers both.
    if (!force && payload.path === lastPath && Date.now() - lastSentAt < BEAT_INTERVAL_MS / 2) return

    lastPath = payload.path
    lastSentAt = Date.now()
    authApi.user.pageActivity(payload).catch(() => {
      // Silent: a missed beat only leaves the console a minute behind.
    })
  }

  const beatSoon = () => {
    if (settle !== null) window.clearTimeout(settle)
    settle = window.setTimeout(() => {
      settle = null
      beat(true)
    }, SETTLE_MS)
  }

  // beat() checks that the tab is visible (and still has a page) itself.
  const onVisibility = () => beat(true)

  const removeAfterEach = router.afterEach((to, from, failure) => {
    if (failure || to.path === from?.path) return
    beatSoon()
  })

  // Signing in (or the token arriving after hydration) starts the beat at once;
  // signing out or starting an impersonation stops it on the next check.
  const stopActorWatch = watch(
    [() => actor.user?.value?.id, () => actor.token?.value, () => authStore.isImpersonating],
    () => beatSoon(),
  )

  nuxtApp.hook('app:mounted', () => {
    document.addEventListener('visibilitychange', onVisibility)
    interval = window.setInterval(() => beat(), BEAT_INTERVAL_MS)
    beatSoon()
  })

  nuxtApp.vueApp.onUnmount(() => {
    removeAfterEach()
    stopActorWatch()
    if (settle !== null) window.clearTimeout(settle)
    if (interval !== null) window.clearInterval(interval)
    document.removeEventListener('visibilitychange', onVisibility)
  })
})
