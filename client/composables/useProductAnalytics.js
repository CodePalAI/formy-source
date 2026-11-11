import { effectScope, readonly, shallowRef, watch } from 'vue'
import { decodeJwtPayload } from '../lib/auth/jwt.js'
import { captureGoogleAnalyticsEvent } from './useGoogleAnalytics.js'
import { mcpTelemetryBlocked } from '../lib/mcp/privacy.js'

/**
 * Shared product sink, including useAmplitude's existing logEvent callers.
 * Never import posthog-js here: the lazy vendor component owns the SDK chunk.
 * Only consented events from one known actor context can wait for that SDK.
 */
const MAX_BUFFERED_EVENTS = 50
const context = shallowRef({ epoch: 0, allowed: false, actorId: null })
let sources = null
let boundary = null
let scope = null
let client = null
let readyEpoch = null
let buffer = []

function readBoundary() {
  const { actor, auth, consent, iframe } = sources
  const user = actor.user.value
  const token = actor.token.value
  const claims = decodeJwtPayload(token)
  const id = user?.id == null ? null : String(user.id)
  const authenticated = actor.isAuthenticated.value
  const local = actor.isLocalActorMode.value
  // Claims only detect a stale user/token pair; they do not authorize a user.
  const known = id !== null && /^[1-9]\d*$/.test(id)
    && (local || (claims?.sub != null && String(claims.sub) === id))
  const unknown = authenticated ? !known : Boolean(token || user)
  const excluded = Boolean(auth.isImpersonating || claims?.impersonating || claims?.admin_impersonating
    || user?.admin || user?.moderator || user?.template_editor || user?.is_blocked)
  return [consent.analyticsAllowed.value === true && !mcpTelemetryBlocked(), iframe, actor.providerName, token,
    authenticated, local, id, unknown, excluded]
}

function refreshContext() {
  const next = readBoundary()
  if (boundary && next.every((value, index) => value === boundary[index])) return
  boundary = next
  resetProductAnalytics()
  const [consented, iframe, , , authenticated, , id, unknown, excluded] = next
  context.value = {
    epoch: context.value.epoch + 1,
    allowed: consented && !iframe && !unknown && !excluded,
    actorId: authenticated && !unknown && !excluded ? id : null,
  }
}

/** Lazy, app-lifetime observer so cold events also see intervening actor flips. */
export function useProductAnalyticsContext() {
  if (import.meta.server) return readonly(context)
  if (!sources) {
    const app = tryUseNuxtApp()
    if (!app) {
      console.error('[analytics] Product context unavailable')
      return readonly(context)
    }
    sources = app.runWithContext(() => ({
      actor: useCurrentActor(),
      auth: useAuthStore(),
      consent: useCookieConsent(),
      iframe: useIsIframe(),
    }))
    // A short-lived caller must not dispose the observer for later events.
    scope = effectScope(true)
    scope.run(() => watch(readBoundary, refreshContext, { flush: 'sync', immediate: true }))
  }
  // Also check at the call boundary, not only in a scheduled Vue watcher.
  refreshContext()
  return readonly(context)
}

function send(eventName, eventData, epoch, destination) {
  const current = useProductAnalyticsContext().value
  if (!current.allowed || current.epoch !== epoch || readyEpoch !== epoch || client !== destination) return false
  try {
    destination.capture(eventName, eventData ?? undefined)
    return true
  } catch (error) {
    console.error('[analytics] Failed to capture event', eventName, error)
    return false
  }
}

export function captureProductEvent(eventName, eventData = null) {
  if (import.meta.server || !eventName) return false
  const current = useProductAnalyticsContext().value
  if (!current.allowed) return false
  captureGoogleAnalyticsEvent(eventName, eventData)

  if (readyEpoch !== current.epoch || !client) {
    if (buffer.length >= MAX_BUFFERED_EVENTS) buffer.shift()
    buffer.push([current.epoch, eventName, eventData])
    return false
  }
  return send(eventName, eventData, current.epoch, client)
}

/** The SDK owner must reset/identify first, then hand over its current epoch. */
export function markProductAnalyticsReady(posthogClient, expectedEpoch = null) {
  if (import.meta.server) return
  const current = useProductAnalyticsContext().value
  const epoch = expectedEpoch ?? current.epoch
  if (!current.allowed || current.epoch !== epoch) return
  if (readyEpoch === epoch && client === posthogClient) return
  if (!posthogClient) {
    console.error('[analytics] markProductAnalyticsReady called without a client')
    return
  }
  client = posthogClient
  readyEpoch = epoch
  const pending = buffer
  buffer = []
  pending.forEach(([eventEpoch, eventName, eventData]) => {
    if (eventEpoch === epoch) send(eventName, eventData, epoch, posthogClient)
  })
}

/** Discard, never replay, events from an invalidated context. */
export function resetProductAnalytics() {
  readyEpoch = null
  client = null
  buffer = []
}

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    scope?.stop()
    resetProductAnalytics()
  })
}
