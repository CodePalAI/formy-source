let sink = null

export function setGoogleAnalyticsSink(next) {
  sink = next
}

export function captureGoogleAnalyticsEvent(eventName, eventData) {
  if (import.meta.server || !sink) return false
  return sink(eventName, eventData)
}

if (import.meta.hot) {
  import.meta.hot.dispose(() => { sink = null })
}
