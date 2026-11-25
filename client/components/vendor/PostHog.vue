<template />

<script>
const readyClients = new WeakSet()
</script>

<script setup>
import posthog from 'posthog-js'
import { markProductAnalyticsReady, resetProductAnalytics, useProductAnalyticsContext } from '~/composables/useProductAnalytics'
import { isCredentialPath } from '~/lib/privacy/credential-routes.js'

const runtimeConfig = useRuntimeConfig()
const isIframe = useIsIframe()
const context = useProductAnalyticsContext()
let active = true
let mounted = false
let started = false
let loaded = false
let applying = false
let appliedEpoch = null
let identifyingEpoch = null

function stopCapture() {
  try {
    posthog.opt_out_capturing()
  } catch (error) {
    console.error('[PostHog] Failed to stop analytics capture', error)
  }
}

function beforeSend(event) {
  const current = useProductAnalyticsContext().value
  if (!active || !current.allowed) return null
  // A page whose URL is a credential (a signed email link) is never measured:
  // the SDK copies that URL, address and signature included, into the event.
  if (typeof window !== 'undefined' && isCredentialPath(window.location.href)) return null
  if (event.properties?.distinct_id != null
    && event.properties.distinct_id !== posthog.get_distinct_id()) return null
  // SDK autocapture/pageleave must obey the same boundary as product events.
  return appliedEpoch === current.epoch
    || (identifyingEpoch === current.epoch && event.event === '$identify') ? event : null
}

function synchronize(capturePageview = false) {
  if (!active || !loaded || applying) return
  applying = true
  const current = useProductAnalyticsContext().value
  appliedEpoch = null
  try {
    if (!current.allowed) {
      posthog.opt_out_capturing()
      posthog.reset()
      return
    }
    const wasOptedOut = posthog.has_opted_out_capturing()
    if (wasOptedOut) posthog.opt_in_capturing({ captureEventName: false })
    const persistedActor = posthog.get_property('$user_id')
    if (persistedActor != null
      && (String(persistedActor) !== current.actorId || posthog.get_distinct_id() !== current.actorId)) {
      posthog.reset()
    }
    if (useProductAnalyticsContext().value.epoch !== current.epoch) return
    if (current.actorId !== null) {
      identifyingEpoch = current.epoch
      posthog.identify(current.actorId)
      identifyingEpoch = null
    }
    if (useProductAnalyticsContext().value.epoch !== current.epoch) return
    appliedEpoch = current.epoch
    markProductAnalyticsReady(posthog, current.epoch)
    if (capturePageview || wasOptedOut) posthog.capture('$pageview')
  } catch (error) {
    appliedEpoch = null
    resetProductAnalytics()
    console.error('[PostHog] Failed to synchronize analytics context', error)
  } finally {
    identifyingEpoch = null
    applying = false
    if (active && useProductAnalyticsContext().value.epoch !== current.epoch) synchronize()
  }
}

function loadPostHog() {
  const key = runtimeConfig.public.posthogKey
  if (!mounted || !active || !key || isIframe || started || !useProductAnalyticsContext().value.allowed) return
  started = true
  try {
    const config = {
      api_host: runtimeConfig.public.posthogHost || 'https://us.i.posthog.com',
      ...(runtimeConfig.public.journey?.enabled !== false && runtimeConfig.public.journey?.replay === true
        ? { disable_session_recording: true } : {}),
      person_profiles: 'identified_only',
      capture_pageview: true,
      capture_pageleave: true,
      before_send: beforeSend,
      loaded: () => {
        readyClients.add(posthog)
        // The SDK can finish after consent, actor, or component lifetime changed.
        if (posthog.get_config('before_send') !== beforeSend) return
        if (!active) {
          stopCapture()
          return
        }
        loaded = true
        synchronize()
      },
    }
    if (posthog.__loaded) {
      posthog.set_config(config)
      if (readyClients.has(posthog)) {
        loaded = true
        synchronize(true)
      }
    } else {
      readyClients.delete(posthog)
      posthog.init(key, config)
    }
  } catch (error) {
    started = false
    loaded = false
    appliedEpoch = null
    resetProductAnalytics()
    console.error('[PostHog] Failed to init', error)
  }
}

watch(context, (current, previous) => {
  if (import.meta.server || !active) return
  if (loaded) synchronize(current.allowed && !previous?.allowed)
  else loadPostHog()
}, { flush: 'sync' })

onMounted(() => {
  if (import.meta.server) return
  mounted = true
  loadPostHog()
})

onBeforeUnmount(() => {
  active = false
  appliedEpoch = null
  resetProductAnalytics()
  if (loaded && posthog.get_config('before_send') === beforeSend) stopCapture()
})
</script>
