import { isCredentialPath } from '~/lib/privacy/credential-routes.js'
import { mcpTelemetryBlocked } from '~/lib/mcp/privacy.js'

export default defineNuxtPlugin(() => {
  if (mcpTelemetryBlocked()) return
  const config = useRuntimeConfig()
  const metaPixelId = String(config.public.metaPixel?.id || '').trim()

  if (!/^\d{8,32}$/.test(metaPixelId)) return

  const router = useRouter()
  const route = useRoute()
  const isIframe = useIsIframe()
  const { marketingAllowed } = useCookieConsent()
  let initialized = false

  function ensurePixel() {
    if (initialized || typeof document === 'undefined') return

    if (typeof window.fbq !== 'function') {
      const fbq = function () {
        if (fbq.callMethod) fbq.callMethod.apply(fbq, arguments)
        else fbq.queue.push(arguments)
      }
      window.fbq = fbq
      window._fbq = fbq
      fbq.push = fbq
      fbq.loaded = true
      fbq.version = '2.0'
      fbq.queue = []

      const script = document.createElement('script')
      script.async = true
      script.src = 'https://connect.facebook.net/en_US/fbevents.js'
      document.head.appendChild(script)
    }

    // The pixel's own history tracking fires a PageView on pushState/popstate,
    // before any router guard can run, so it would report credential URLs and
    // respondent pages. It must be off before `init`; the router hook below
    // sends the PageViews for pages that may be measured.
    window.fbq.disablePushState = true
    window.fbq('init', metaPixelId)
    initialized = true
  }

  function applyConsent(allowed, trackPageView = false, targetRoute = route) {
    const credentialRoute = isCredentialPath(targetRoute.fullPath || targetRoute.path)
    const canMeasure = allowed && !isIframe && targetRoute.name !== 'forms-slug' && !credentialRoute
    if (!canMeasure) {
      if (initialized && typeof window.fbq === 'function') window.fbq('consent', 'revoke')
      return
    }

    ensurePixel()
    window.fbq('consent', 'grant')
    if (trackPageView) window.fbq('track', 'PageView')
  }

  watch(marketingAllowed, (allowed) => applyConsent(allowed, allowed, route), { immediate: true })

  router.afterEach((to, from, failure) => {
    if (failure || to.fullPath === from.fullPath) return
    applyConsent(marketingAllowed.value, to.name !== 'forms-slug' && !isCredentialPath(to.fullPath || to.path), to)
  })
})