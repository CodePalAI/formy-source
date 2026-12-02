import { normalizeMarketingEvent } from '../lib/marketing/conversions.js'
import { mcpTelemetryBlocked } from '../lib/mcp/privacy.js'

const dispatchedEventIds = new Set()

export function useMarketingConversions() {
  function track(event) {
    if (import.meta.server) return false
    if (mcpTelemetryBlocked()) return false
    if (!useCookieConsent().marketingAllowed.value) return false

    const normalized = normalizeMarketingEvent(event)
    if (!normalized || dispatchedEventIds.has(normalized.id)) return false

    const { name, id, data } = normalized
    try {
      if (typeof window.fbq === 'function') {
        window.fbq(name === 'ActivatedAccount' ? 'trackCustom' : 'track', name, data, { eventID: id })
      }

      window.dataLayer = window.dataLayer || []
      window.dataLayer.push({
        event: 'marketing_conversion',
        marketing_event_name: name,
        marketing_event_id: id,
        ...data,
      })
      dispatchedEventIds.add(id)
      return true
    } catch (error) {
      console.error('[Marketing] Failed to dispatch conversion event', error)
      return false
    }
  }

  return { track }
}

export function __resetMarketingConversionsForTests() {
  dispatchedEventIds.clear()
}