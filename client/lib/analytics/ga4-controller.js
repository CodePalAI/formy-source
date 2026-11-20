import {
  GA4_CONTRACT, GA4_DATA_LAYER_EVENT, GA4_PUBLIC_EVENT_NAMES, ga4Campaign, ga4DeploymentAllowed,
  ga4Page, ga4ProductEvent, ga4Referrer,
} from './ga4.js'
import { journeyToolOnPath } from './journey.js'

export function createGa4Controller({
  env, hostname, measurementId, getContext, push, setBoundary, referrer = '',
}) {
  const deploymentAllowed = ga4DeploymentAllowed({ env, hostname, measurementId })
  const registeredActors = new Set()
  let route = null
  let mounted = false
  let navigating = false
  let lastPage = null
  let previousPage = ga4Referrer(referrer)
  let campaign = {}
  let hasMeasured = false

  function boundary() {
    const context = getContext()
    const page = ga4Page(route, context.actorId)
    const allowed = deploymentAllowed && mounted && !navigating && context.allowed && page !== null
    setBoundary({ allowed, epoch: context.epoch })
    return { allowed, context, page }
  }

  function send(event, current) {
    const payload = {
      event: GA4_DATA_LAYER_EVENT,
      formy_analytics_contract: GA4_CONTRACT,
      formy_analytics_epoch: current.context.epoch,
      formy_analytics_measurement_id: measurementId,
      formy_analytics_event_name: event.name,
      formy_analytics_page_location: current.page.location,
      formy_analytics_page_title: current.page.title,
      formy_analytics_page_referrer: previousPage,
      formy_analytics_content_group: current.page.group,
      formy_analytics_method: event.method,
      formy_analytics_fields_count: event.fieldsCount ?? undefined,
      formy_analytics_campaign_source: campaign.source,
      formy_analytics_campaign_medium: campaign.medium,
      formy_analytics_campaign_name: campaign.name,
      formy_analytics_journey_version: event.journey_version,
      formy_analytics_tool_id: event.tool_id,
      formy_analytics_workflow_id: event.workflow_id,
      formy_analytics_placement: event.placement,
      formy_analytics_output_format: event.output_format,
      formy_analytics_blocked_reason: event.blocked_reason,
      formy_analytics_source_family: event.source_family,
    }
    try {
      push(payload)
      hasMeasured = true
      return true
    } catch (error) {
      console.error('[GA4] Failed to dispatch event', event.name, error)
      return false
    }
  }

  function refresh() {
    const current = boundary()
    if (!current.allowed) return false
    if (current.page.pageView && lastPage !== current.page.location) {
      if (lastPage) previousPage = lastPage
      campaign = ga4Campaign(route.query)
      if (send({ name: 'page_view' }, current)) lastPage = current.page.location
    }
    return true
  }

  function settle(nextRoute) {
    const next = ga4Page(nextRoute, getContext().actorId)
    if (!next) {
      previousPage = ''
      lastPage = null
    }
    route = nextRoute
    navigating = false
    return refresh()
  }

  function suspend() {
    navigating = true
    boundary()
  }

  function mount(initialRoute) {
    mounted = true
    return settle(initialRoute)
  }

  function revokeConsent() {
    lastPage = null
    if (hasMeasured) previousPage = ''
    campaign = {}
    boundary()
  }

  function capture(eventName, data) {
    const event = ga4ProductEvent(eventName, data)
    if (!event) return false
    if (event.tool_id && !journeyToolOnPath(event.tool_id, route?.path)) return false
    const current = boundary()
    if (!current.allowed || (current.context.actorId === null && !GA4_PUBLIC_EVENT_NAMES.includes(event.name))) return false
    if (event.name === 'sign_up' && registeredActors.has(current.context.actorId)) return false
    if (!send(event, current)) return false
    if (event.name === 'sign_up') registeredActors.add(current.context.actorId)
    return true
  }

  return { mount, settle, suspend, refresh, capture, revokeConsent, syncBoundary: boundary }
}
