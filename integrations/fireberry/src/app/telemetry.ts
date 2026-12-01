import { api } from '../core/api'

/*
 * Timings Formy keeps about the integration, with nothing but the
 * organization's id: the first open, panel opens, and how long it took to
 * show a customer's own form (the target is under five seconds). Each is
 * sent once per browser session, and a failure is never shown to anyone.
 */
/** The API's names (PartnerEvent); FireberryConnectTest checks this list against the endpoint. */
type BeaconEvent = 'first_open' | 'panel_open' | 'time_to_first_preview'

export function beacon(org: string, component: 'side' | 'record' | 'global', event: BeaconEvent, valueMs?: number): void {
  const onceKey = `formy:beacon:${org}:${component}:${event}`
  try {
    if (sessionStorage.getItem(onceKey)) return
    sessionStorage.setItem(onceKey, '1')
  } catch {
    // Without storage, at most once per page.
  }

  if (event === 'panel_open') {
    const firstKey = `formy:first-open:${org}`
    try {
      if (!localStorage.getItem(firstKey)) {
        localStorage.setItem(firstKey, String(Date.now()))
        void api.beacon({ org_id: org, component, event: 'first_open', value_ms: null }).catch(() => undefined)
      }
    } catch {
      // A browser without storage reports panel opens only.
    }
  }

  void api.beacon({ org_id: org, component, event, value_ms: valueMs ?? null }).catch(() => undefined)
}
