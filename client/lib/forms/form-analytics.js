// What a form's analytics setting may load on the public form page. Mirrors
// api/app/Service/Forms/FormAnalyticsPolicy.php: each provider's id has a fixed
// shape, and a Google Tag Manager container, which runs whatever its owner
// puts in it outside Formy, loads only where the form's custom code may run,
// whichever provider its id was saved under. Google Analytics also takes the
// other ids gtag.js loads (GT- Google tag, AW- Google Ads); ids are compared
// trimmed and upper-cased, as the server does.

export const ANALYTICS_PROVIDERS = Object.freeze(['meta_pixel', 'google_analytics', 'gtm'])

export const OWNER_SCRIPT_PROVIDERS = Object.freeze(['gtm'])

const TRACKING_ID_PATTERNS = Object.freeze({
  meta_pixel: /^[0-9]{10,20}$/,
  google_analytics: /^(?:G|GT|AW)-[A-Z0-9]{4,20}$/,
  gtm: /^GTM-[A-Z0-9]{4,12}$/,
})

export const normalizeTrackingId = (provider, trackingId) => {
  if (typeof trackingId !== 'string') return trackingId
  const trimmed = trackingId.trim()
  if (!trimmed) return null
  return provider === 'google_analytics' || provider === 'gtm' ? trimmed.toUpperCase() : trimmed
}

export const isValidTrackingId = (provider, trackingId) => {
  const pattern = TRACKING_ID_PATTERNS[provider]
  return !!pattern && typeof trackingId === 'string' && pattern.test(trackingId)
}

export const providerNeedsOwnerScripts = provider => OWNER_SCRIPT_PROVIDERS.includes(provider)

// The provider an id actually loads: a container id under Google Analytics
// loads that container through gtag.js, so it is judged as Tag Manager.
export const canonicalProvider = (provider, trackingId) =>
  provider === 'google_analytics' && isValidTrackingId('gtm', trackingId) ? 'gtm' : provider

/**
 * The provider and id to load, or null when nothing may load.
 * `ownerScriptsAllowed` is true only where the form's custom code may run.
 */
export const loadableAnalytics = ({ provider: savedProvider, trackingId: savedTrackingId, ownerScriptsAllowed = false }) => {
  const trackingId = normalizeTrackingId(savedProvider, savedTrackingId)
  const provider = canonicalProvider(savedProvider, trackingId)
  if (!ANALYTICS_PROVIDERS.includes(provider)) return null
  if (providerNeedsOwnerScripts(provider) && !ownerScriptsAllowed) return null
  if (!isValidTrackingId(provider, trackingId)) return null
  return { provider, trackingId }
}
