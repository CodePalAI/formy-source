import { captureProductEvent } from '~/composables/useProductAnalytics'
import { mcpTelemetryBlocked } from '~/lib/mcp/privacy.js'

let amplitudeClient = null
let amplitudeLoadPromise = null

const ensureAmplitudeClient = async (amplitudeCode) => {
  if (process.server || !amplitudeCode || mcpTelemetryBlocked()) return null
  if (amplitudeClient) return amplitudeClient

  if (!amplitudeLoadPromise) {
    amplitudeLoadPromise = import('amplitude-js')
      .then((module) => {
        const amplitude = module.default || module
        amplitudeClient = amplitude.getInstance()
        amplitudeClient.init(amplitudeCode, null, {
          includeReferrer: true,
          includeUtm: true,
          includeGclid: true,
          includeFbclid: true,
        })
        return amplitudeClient
      })
      .catch((error) => {
        amplitudeLoadPromise = null
        console.error('[Amplitude] Failed to load SDK', error)
        return null
      })
  }

  return amplitudeLoadPromise
}

export function useAmplitude () {
  const config = useRuntimeConfig()
  const amplitudeCode = config.public.amplitudeCode
  const isProduction = config.public.env === 'production'
  const { analyticsAllowed } = useCookieConsent()

  const logEvent = function (eventName, eventData) {
    if (mcpTelemetryBlocked()) return
    if (!isProduction) {
      console.log('[DEBUG] Amplitude logged event:', eventName, eventData)
    }

    if (eventData && typeof eventData !== 'object') {
      throw new Error('Amplitude event value must be an object.')
    }

    if (!analyticsAllowed.value) return

    // Formy: PostHog is the vendor configured in production, Amplitude is not.
    // Mirror every event there so this instrumentation is actually recorded.
    captureProductEvent(eventName, eventData)

    ensureAmplitudeClient(amplitudeCode).then((client) => {
      if (!mcpTelemetryBlocked()) client?.logEvent(eventName, eventData)
    })
  }

  const setUser = function (user) {
    if (mcpTelemetryBlocked() || !analyticsAllowed.value) return

    ensureAmplitudeClient(amplitudeCode).then((client) => {
      if (!client || mcpTelemetryBlocked()) return
      client.setUserId(user.id)
      client.setUserProperties({
        email: user.email,
        subscribed: user.is_subscribed,
        enterprise_subscription: user.has_enterprise_subscription,
      })
    })
  }

  return {
    logEvent,
    setUser,
    amplitude: amplitudeClient,
  }
}