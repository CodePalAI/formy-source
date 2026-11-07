/**
 * Captures the visitor's first-touch acquisition snapshot on initial mount.
 * Runs once per visitor (the composable no-ops when the cookie already
 * exists), independent of whether a UTM param is present — so organic and
 * direct traffic is attributed too. See composables/useAttribution.js.
 *
 * Capture is not conditional on the cookie banner: this is first-party data
 * about our own site, read only by our own admin dashboard. Waiting for
 * marketing consent meant nearly every sign-up arrived unattributed.
 */
import { mcpTelemetryBlocked } from '~/lib/mcp/privacy.js'
import { isCashCowPage } from '~/lib/cashcow/routes.js'
import { isPartnerPrivatePage } from '~/lib/fireberry/routes.js'

export default defineNuxtPlugin((nuxtApp) => {
  if (mcpTelemetryBlocked()) return
  const route = useRoute()
  // A CashCow page's query is a credential (signed_request, link state), never
  // campaign data: record where the visitor came from, not what they carried.
  // The Fireberry popup and a fill link carry credentials the same way.
  const initialRoute = isCashCowPage(route.path)
    ? { path: route.path, query: { utm_source: 'cashcow', utm_medium: 'app_market' } }
    : isPartnerPrivatePage(route.path)
      ? { path: route.path.startsWith('/r/') ? '/r' : route.path, query: { utm_source: 'fireberry', utm_medium: 'crm_app' } }
      : { path: route.path, query: { ...route.query } }

  nuxtApp.hook('app:mounted', () => {
    try {
      useAttribution().captureFirstTouch(initialRoute)
    } catch {
      // Attribution is best-effort; never interrupt app startup.
    }
  })
})
