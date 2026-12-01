/**
 * Keeps a partner or referral link's ref for this tab, from the page the link
 * opened through to signup. See lib/auth/credited-ref.js.
 */
import { creditedRefFromHash, rememberCreditedRef, rememberCreditedRefFromLocation } from '~/lib/auth/credited-ref.js'
import { mcpTelemetryBlocked } from '~/lib/mcp/privacy.js'

export default defineNuxtPlugin((nuxtApp) => {
  if (mcpTelemetryBlocked()) return
  rememberCreditedRefFromLocation(window.location)
  useRouter().afterEach((to) => {
    rememberCreditedRef(to.query?.ref)
  })
  // Drop the `#ref=` hand-over from the address bar once the page is up, so it
  // is not shared onward. The router is not involved: the fragment names no
  // anchor and the page must not re-render or scroll.
  nuxtApp.hook('app:mounted', () => {
    const { pathname, search, hash } = window.location
    if (!creditedRefFromHash(hash)) return
    try {
      const url = `${pathname}${search}`
      const state = window.history.state && typeof window.history.state === 'object'
        ? { ...window.history.state, current: url }
        : window.history.state
      window.history.replaceState(state, '', url)
    } catch {
      // The credit is already kept; a fragment left in the address bar is harmless.
    }
  })
})
