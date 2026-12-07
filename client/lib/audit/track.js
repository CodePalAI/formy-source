/**
 * Client-side emitter for the platform event log.
 *
 * Everything the server can observe on its own is recorded on the server, where
 * it cannot be forged. This file covers the rest: a Nuxt route change is a
 * browser-only event, so page views, in-app searches and checkout-screen visits
 * have no server-side trace at all unless the browser says so.
 *
 * Two rules shape the whole module:
 *
 *  - **It must never affect the app.** No thrown errors, no awaited requests,
 *    no blocking of a navigation. A failed audit write is worth strictly less
 *    than a working page, so every failure is swallowed on purpose.
 *  - **It must survive unload.** The final event of a session — the one that
 *    tells you the visitor left on the pricing page — is sent while the tab is
 *    closing, when a normal `fetch` gets cancelled. `sendBeacon` is used
 *    wherever it exists precisely for that moment.
 */

import { ensureVisitorId } from './visitor.js'
import { AUTHORING_CONTRACT, authoringPayload, isFormUrl } from './routes.js'
import { redactPath, redactUrl } from './redact.js'
import { TEMPLATE_SELECTION_CONTRACT, normalizeTemplateSelection } from './public-template.js'
import { SEND_STEP_CONTRACT, SEND_STEP_EVENT, sendStepPayload } from './send-step.js'

const ENDPOINT_PATH = '/audit/events'

// Nuxt plugins configure this once; nothing else needs to know the API origin.
const state = {
  endpoint: null,
  enabled: false,
  locale: null,
  token: () => null,
  authoringAllowed: () => false,
  templateAllowed: () => false,
}

export function configureAuditTracking({ baseUrl, enabled = true, locale = null, token = null, authoringAllowed = null, templateAllowed = null } = {}) {
  const origin = String(baseUrl || '').replace(/\/+$/, '')
  state.endpoint = origin ? `${origin}${ENDPOINT_PATH}` : ENDPOINT_PATH
  state.enabled = enabled !== false
  state.locale = locale
  if (typeof token === 'function') state.token = token
  if (typeof authoringAllowed === 'function') state.authoringAllowed = authoringAllowed
  if (typeof templateAllowed === 'function') state.templateAllowed = templateAllowed
}

export function setAuditTrackingLocale(locale) {
  state.locale = locale || null
}

function viewport() {
  if (typeof window === 'undefined') return null
  const w = window.innerWidth
  const h = window.innerHeight
  return Number.isFinite(w) && Number.isFinite(h) ? `${Math.round(w)}x${Math.round(h)}` : null
}

/**
 * Drop keys the API would reject anyway rather than shipping nulls.
 * `properties` values are coerced to strings because the endpoint validates
 * them as strings and would 422 the whole event over one numeric plan id.
 */
function clean(payload) {
  const out = {}
  for (const [key, value] of Object.entries(payload)) {
    if (value === null || value === undefined || value === '') continue
    if (key === 'properties') {
      const props = {}
      for (const [propKey, propValue] of Object.entries(value || {})) {
        if (propValue === null || propValue === undefined || propValue === '') continue
        props[propKey] = String(propValue).slice(0, 255)
      }
      if (Object.keys(props).length) out.properties = props
      continue
    }
    out[key] = value
  }
  return out
}

/**
 * Fire one event. Always returns `undefined` and never rejects — callers are
 * UI code and must not have to think about this.
 *
 * Delivery is chosen for *attribution*, not convenience. `sendBeacon` cannot
 * set an `Authorization` header, so a beacon from a signed-in user would be
 * filed against a guest — the log would claim nobody was logged in all day.
 * So a normal `fetch` carrying the token is the default, and the beacon is
 * used only when the page is going away (`beacon: true`), where the choice is
 * between a slightly under-attributed row and no row at all. Signed-out
 * visitors get the beacon path for free either way, since there is no identity
 * to lose.
 */
export function trackAuditEvent(event, payload = {}, { beacon = false } = {}) {
  if (!state.enabled || !state.endpoint) return
  if (typeof window === 'undefined') return

  const sendStep = event === SEND_STEP_EVENT || payload.properties?.send_contract === SEND_STEP_CONTRACT
  const authoring = sendStep || payload.properties?.audit_contract === AUTHORING_CONTRACT
  const templateSelection = event === 'template.selected' || payload.properties?.template_contract === TEMPLATE_SELECTION_CONTRACT
  if (sendStep) {
    // Same standing as an authoring view: a signed-in author on their own
    // form's share page, rebuilt so nothing but the step and action travels.
    const safe = sendStepPayload(window.location.pathname, {
      formId: payload.targetId,
      step: payload.properties?.step,
      action: payload.properties?.action,
    })
    if (event !== SEND_STEP_EVENT || !safe || !state.authoringAllowed()) return
    payload = safe
  } else if (templateSelection) {
    const safe = normalizeTemplateSelection(payload, window.location.pathname)
    if (event !== 'template.selected' || !safe || !state.templateAllowed()) return
    payload = safe
  } else if (authoring) {
    const safe = authoringPayload(window.location.pathname, payload.properties.route, payload.targetId, payload.properties.phase)
    if (event !== 'navigation.page_view' || !safe || payload.url !== safe.url || payload.path !== safe.path || !state.authoringAllowed()) return
    // Rebuild, rather than redact a blacklist: titles, queries and arbitrary
    // properties can all contain the author's private data.
    payload = { ...safe, durationMs: payload.durationMs }
  } else if (isFormUrl(window.location.href) || isFormUrl(payload.url) || isFormUrl(payload.path)) {
    return
  }

  const pageUrl = redactUrl(window.location.href)
  const sensitivePage = pageUrl !== window.location.href
  let body
  try {
    body = JSON.stringify(
      clean({
        event,
        url: payload.url ? redactUrl(payload.url) : pageUrl,
        path: redactPath(payload.path || window.location.pathname),
        title: authoring || templateSelection ? null : payload.title ?? (typeof document !== 'undefined' ? document.title : null),
        referrer: authoring || templateSelection || isFormUrl(payload.referrer) ? null : redactUrl(payload.referrer, window.location.origin),
        search: authoring || templateSelection ? null : payload.search,
        // No `target_type`: the kind of record an event points at is fixed
        // per event on the server, because this payload is unauthenticated and
        // a caller-chosen target lets a stranger file a row against any
        // account they can name. Only the id travels.
        target_id: payload.targetId ? String(payload.targetId) : null,
        duration_ms: Number.isFinite(payload.durationMs) ? Math.round(payload.durationMs) : null,
        viewport: authoring || templateSelection ? null : viewport(),
        locale: authoring || templateSelection ? null : payload.locale || state.locale,
        visitor_id: ensureVisitorId(),
        properties: payload.properties,
      }),
    )
  } catch {
    return
  }

  let token = null
  try {
    token = state.token()
  } catch {
    token = null
  }

  // A token can only be attached by fetch, so it wins over the beacon unless
  // the caller says the page is unloading.
  // A beacon cannot suppress the HTTP Referer on a same-origin endpoint.
  // Keep credential-bearing pages on fetch, including their unload events.
  if (!authoring && !templateSelection && !sensitivePage && (beacon || !token)) {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
        const blob = new Blob([body], { type: 'application/json' })
        if (navigator.sendBeacon(state.endpoint, blob)) return
      }
    } catch {
      // Fall through to fetch.
    }
  }

  const headers = { 'Content-Type': 'application/json', accept: 'application/json' }
  if (token) headers.Authorization = `Bearer ${token}`

  try {
    fetch(state.endpoint, {
      method: 'POST',
      headers,
      body,
      keepalive: true,
      mode: 'cors',
      credentials: 'omit',
      // Unlike sendBeacon, fetch can suppress a same-origin HTTP Referer and
      // retain the true actor on an authoring exit.
      ...(authoring || templateSelection || sensitivePage ? { referrerPolicy: 'no-referrer' } : {}),
    }).catch(() => {})
  } catch {
    // Audit tracking is best-effort by design.
  }
}
