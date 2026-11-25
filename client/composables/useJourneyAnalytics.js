import { JOURNEY_CONTRACT, journeyPayload, journeyToolOnPath } from '../lib/analytics/journey.js'

export function useJourneyAnalytics(tool) {
  const route = useRoute()
  const { logEvent } = useAmplitude()
  const context = useProductAnalyticsContext()

  function record(eventName, details = {}) {
    if (import.meta.server || !context.value.allowed || !journeyToolOnPath(toValue(tool), route.path)) return false
    const payload = journeyPayload(eventName, {
      ...details, tool_id: toValue(tool), journey_version: JOURNEY_CONTRACT,
    })
    if (!payload) {
      console.error('[journey] Unsupported event definition', eventName)
      return false
    }
    logEvent(eventName, payload)
    return true
  }
  return { record, context }
}
