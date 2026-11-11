import { createGa4Controller } from '../lib/analytics/ga4-controller.js'
import { GA4_MEASUREMENT_ID } from '../lib/analytics/ga4.js'
import { useProductAnalyticsContext } from '../composables/useProductAnalytics.js'
import { setGoogleAnalyticsSink } from '../composables/useGoogleAnalytics.js'
import { isCredentialPath } from '../lib/privacy/credential-routes.js'
import { mcpTelemetryBlocked } from '~/lib/mcp/privacy.js'

export default defineNuxtPlugin((nuxtApp) => {
  if (mcpTelemetryBlocked()) return
  const config = useRuntimeConfig()
  const gtmId = config.public.gtm?.id
  const googleAdsId = config.public.googleAds?.id
  const measurementId = config.public.googleAnalytics?.id

  const route = useRoute()
  const router = useRouter()
  const isIframe = useIsIframe()
  const { analyticsAllowed, marketingAllowed } = useCookieConsent()
  let activeRoute = route
  const isPublicFormPage = () => activeRoute.name === 'forms-slug'
  const isCredentialRoute = (targetRoute = activeRoute) => isCredentialPath(targetRoute.fullPath || targetRoute.path)
  
  const gtm = useGtm()

  // Keep the destination disabled even if a different tag loads the Google SDK.
  window[`ga-disable-${GA4_MEASUREMENT_ID}`] = true
  window.formyAnalyticsAllowed = false
  window.formyAnalyticsEpoch = -1
  if (!gtmId || gtmId === 'GTM-XXXXXX' || !gtm || isIframe) return {}

  window.dataLayer = window.dataLayer || []
  function gtag() {
    window.dataLayer.push(arguments)
  }

  let googleAdsConfigured = false
  const analyticsContext = useProductAnalyticsContext()
  const ga4 = createGa4Controller({
    env: config.public.env,
    hostname: window.location.hostname,
    measurementId,
    getContext: () => analyticsContext.value,
    referrer: document.referrer,
    push: (event) => window.dataLayer.push(event),
    setBoundary: ({ allowed, epoch }) => {
      window[`ga-disable-${GA4_MEASUREMENT_ID}`] = !allowed
      window.formyAnalyticsAllowed = allowed
      window.formyAnalyticsEpoch = epoch
    },
  })
  setGoogleAnalyticsSink(ga4.capture)

  function ensureGoogleAdsTag() {
    if (!googleAdsId || document.getElementById('formy-google-ads-tag')) return

    if (!googleAdsConfigured) {
      if (typeof window.gtag !== 'function') window.gtag = gtag
      gtag('js', new Date())
      gtag('config', googleAdsId, { allow_enhanced_conversions: false })
      googleAdsConfigured = true
    }

    const script = document.createElement('script')
    script.id = 'formy-google-ads-tag'
    script.async = true
    script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(googleAdsId)}`
    script.onerror = () => {
      script.remove()
      console.error('[Google Ads] Failed to load the Google tag. Check network access or content blockers.')
    }
    document.head.appendChild(script)
  }

  gtag('consent', 'default', {
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
    analytics_storage: 'denied',
    functionality_storage: 'granted',
    security_storage: 'granted',
  })
  gtag('set', 'anonymize_ip', true)

  function applyConsent(onPublicForm, onCredentialRoute = isCredentialRoute()) {
    const analytics = analyticsAllowed.value && !onPublicForm && !onCredentialRoute
    const marketing = marketingAllowed.value && !onPublicForm && !onCredentialRoute

    gtag('consent', 'update', {
      ad_storage: marketing ? 'granted' : 'denied',
      ad_user_data: marketing ? 'granted' : 'denied',
      ad_personalization: marketing ? 'granted' : 'denied',
      analytics_storage: analytics ? 'granted' : 'denied',
    })
    gtm.enable(analytics || marketing)
    if (marketing) ensureGoogleAdsTag()
  }

  const stopConsent = watch([analyticsAllowed, marketingAllowed, analyticsContext], () => {
    // Disable the destination before a withdrawal updates Consent Mode.
    if (!analyticsAllowed.value) ga4.revokeConsent()
    else ga4.syncBoundary()
    applyConsent(isPublicFormPage(), isCredentialRoute())
    ga4.refresh()
  }, { immediate: true, flush: 'sync' })
  const stopBefore = router.beforeEach((to) => {
    ga4.suspend()
    if (to.name === 'forms-slug' || isCredentialPath(to.fullPath || to.path)) applyConsent(to.name === 'forms-slug', isCredentialPath(to.fullPath || to.path))
  })
  const stopAfter = router.afterEach((to, from, failure) => {
    activeRoute = failure ? from : to
    applyConsent(isPublicFormPage(), isCredentialRoute())
    if (isCredentialRoute()) {
      ga4.suspend()
      return
    }
    ga4.settle(activeRoute)
  })
  nuxtApp.hook('app:mounted', () => {
    activeRoute = router.currentRoute.value
    applyConsent(isPublicFormPage(), isCredentialRoute())
    if (!isCredentialRoute()) ga4.mount(activeRoute)
  })

  if (import.meta.hot) {
    import.meta.hot.dispose(() => {
      ga4.suspend()
      setGoogleAnalyticsSink(null)
      stopConsent()
      stopBefore()
      stopAfter()
    })
  }
  
  return {}
}) 