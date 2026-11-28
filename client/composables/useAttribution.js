/**
 * First-touch acquisition capture.
 *
 * Records a single first-touch snapshot (landing page, referrer, UTM, click
 * ids) the very first time a visitor lands, and keeps it in a long-lived
 * first-party cookie so it survives the journey from a marketing page through
 * to sign-up. The payload is attached to register / OAuth requests and
 * normalized server-side into the admin acquisition columns.
 *
 * Capture is deliberately NOT gated on marketing consent. This is first-party
 * data about our own site — which page someone landed on and what sent them —
 * used only to answer "where did this account come from" inside our own admin
 * dashboard. Gating it meant that every visitor who ignored the cookie banner
 * or chose "necessary only" (i.e. almost everyone) signed up completely
 * unattributed, which made the backoffice's source column permanently empty.
 *
 * What IS still gated is the Meta advertising identifiers `_fbp` / `_fbc`:
 * those are third-party ad-tech cookies set for cross-site measurement, and
 * they only leave the browser once marketing consent is granted. Same for the
 * `marketing_consent` flag the API records against the user.
 */
import { redactPath } from '../lib/audit/redact.js'

const COOKIE_NAME = 'formy_attribution'
const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365
const COOKIE_MAX_BYTES = 3800
const COOKIE_ATTRIBUTE_BYTES = 128
const CAMPAIGN_FIELDS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content']
const CLICK_FIELDS = ['gclid', 'fbclid', 'fbp', 'fbc']
const OPTIONAL_FIELDS = ['utm_content', 'utm_term', 'screen', 'language', 'fbp', 'fbc', 'gclid', 'fbclid', 'utm_campaign', 'referrer', 'landing_page', 'utm_source', 'utm_medium']

function cleanText(value, limit = 255) {
  if (typeof value !== 'string') return null
  // Remove controls and unpaired surrogates before URI-encoding the cookie.
  const text = value.replace(/[\p{Cc}\p{Cs}]/gu, '').trim()
  return text ? Array.from(text).slice(0, limit).join('') : null
}

function cleanUrl(value, pathOnly = false, bounded = true) {
  if (typeof value !== 'string' || !value.trim()) return null
  const raw = value.trim()
  if (pathOnly && !raw.startsWith('/') && !/^https?:\/\//i.test(raw)) return null

  try {
    const url = new URL(raw, pathOnly ? 'https://attribution.invalid' : undefined)
    if (!['https:', 'http:', 'android-app:'].includes(url.protocol)) return null
    if (pathOnly && (raw.startsWith('//') || url.protocol === 'android-app:')) return null
    url.username = ''
    url.password = ''
    url.hash = ''
    url.search = ''
    url.pathname = redactPath(decodeURIComponent(url.pathname))
    if (pathOnly) return !bounded || url.pathname.length <= 512 ? url.pathname : null
    // Referrers need no query, fragment or credentials for channel attribution.
    const origin = `${url.protocol}//${url.host}/`
    return url.href.length <= 2048 ? url.href : origin.length <= 2048 ? origin : null
  } catch (error) {
    if (!(error instanceof TypeError) && !(error instanceof URIError)) throw error
    return null
  }
}

function hasAcquisition(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  return Boolean(cleanUrl(value.landing_page, true, false) || cleanUrl(value.referrer)
    || [...CAMPAIGN_FIELDS, 'gclid', 'fbclid'].some(key => cleanText(value[key])))
}

function cleanSnapshot(value) {
  const omitted = new Set(
    Array.isArray(value.omitted_fields)
      ? value.omitted_fields.filter(key => OPTIONAL_FIELDS.includes(key))
      : [],
  )
  const snapshot = {
    landing_page: cleanUrl(value.landing_page, true),
    referrer: cleanUrl(value.referrer),
  }
  for (const key of CAMPAIGN_FIELDS) snapshot[key] = cleanText(value[key])
  for (const key of CLICK_FIELDS) {
    const text = cleanText(value[key], 256)
    snapshot[key] = text && text.length <= 255 ? text : null
  }
  snapshot.language = cleanText(value.language, 35)
  const screen = value.screen
  snapshot.screen = screen && [screen.width, screen.height]
    .every(dimension => Number.isInteger(dimension) && dimension > 0 && dimension <= 100000)
    ? { width: screen.width, height: screen.height }
    : null
  snapshot.captured_at = cleanText(
    typeof value.captured_at === 'number' && Number.isFinite(value.captured_at)
      ? String(value.captured_at) : value.captured_at,
    64,
  )
  if (Number.isSafeInteger(value.capture_version) && value.capture_version > 0) {
    snapshot.capture_version = value.capture_version
  }
  if (['fresh', 'recovered_invalid'].includes(value.capture_status)) {
    snapshot.capture_status = value.capture_status
  }
  for (const key of OPTIONAL_FIELDS) {
    if (value[key] != null && (typeof value[key] !== 'string' || value[key].trim() !== '')
      && snapshot[key] == null) omitted.add(key)
  }
  for (const key of CAMPAIGN_FIELDS) {
    if (typeof value[key] === 'string' && Array.from(value[key]).length > 255) omitted.add(key)
  }
  const updateOmissions = () => {
    if (omitted.size) snapshot.omitted_fields = [...omitted]
  }
  updateOmissions()

  const bytes = () => COOKIE_NAME.length + 1
    + encodeURIComponent(JSON.stringify(snapshot)).length + COOKIE_ATTRIBUTE_BYTES

  for (const key of OPTIONAL_FIELDS) {
    if (bytes() <= COOKIE_MAX_BYTES) break
    if (snapshot[key] == null) continue
    if (key === 'referrer') {
      const url = new URL(snapshot.referrer)
      snapshot.referrer = `${url.protocol}//${url.host}/`
      omitted.add(key)
      updateOmissions()
      if (bytes() <= COOKIE_MAX_BYTES) break
    }
    snapshot[key] = null
    omitted.add(key)
    updateOmissions()
  }
  return snapshot
}

function readBrowserCookie(name) {
  if (typeof document === 'undefined' || typeof document.cookie !== 'string') return null
  const prefix = `${encodeURIComponent(name)}=`
  const match = document.cookie.split(';').map((part) => part.trim()).find((part) => part.startsWith(prefix))
  if (!match) return null
  try {
    return decodeURIComponent(match.slice(prefix.length))
  } catch (error) {
    if (!(error instanceof URIError)) throw error
    console.warn('Attribution ignored an invalid advertising cookie encoding.')
    return null
  }
}

export function useAttribution() {
  const { marketingAllowed } = useCookieConsent()
  const cookie = useCookie(COOKIE_NAME, {
    maxAge: ONE_YEAR_SECONDS,
    sameSite: 'lax',
    path: '/',
    default: () => null,
  })
  // useCookie callers have independent refs until their watchers write. Keep
  // the first observation available to request preparation in that same tick.
  const attribution = useState('formy-first-touch', () => null)
  if (!hasAcquisition(attribution.value) && hasAcquisition(cookie.value)) {
    attribution.value = cookie.value
  }

  /**
   * Record the first-touch snapshot once. No-op on the server, on repeat
   * visits (cookie already set), and it never overwrites an earlier touch.
   */
  function captureFirstTouch(route) {
    if (import.meta.server) return
    if (hasAcquisition(attribution.value)) return

    const query = route?.query ?? {}
    const pick = (key) => {
      const value = query[key]
      return typeof value === 'string' && value.trim() !== '' ? value : null
    }

    const referrer = typeof document !== 'undefined' && document.referrer ? document.referrer : null
    const landingPath = route?.path
      || (typeof window !== 'undefined' ? window.location.pathname : null)

    const snapshot = cleanSnapshot({
      // Path only (no query) so aggregate "top landing pages" groups cleanly.
      landing_page: landingPath,
      referrer,
      utm_source: pick('utm_source'),
      utm_medium: pick('utm_medium'),
      utm_campaign: pick('utm_campaign'),
      utm_term: pick('utm_term'),
      utm_content: pick('utm_content'),
      gclid: pick('gclid'),
      fbclid: pick('fbclid'),
      // Meta's own cookies, which only exist at all once the pixel has been
      // allowed to run. Re-read at send time so a visitor who consents after
      // first touch still gets them attached.
      fbp: marketingAllowed.value ? readBrowserCookie('_fbp') : null,
      fbc: marketingAllowed.value ? readBrowserCookie('_fbc') : null,
      language: typeof navigator !== 'undefined' ? navigator.language : null,
      screen: typeof window !== 'undefined' && window.screen
        ? { width: window.screen.width, height: window.screen.height }
        : null,
      captured_at: new Date().toISOString(),
      capture_version: 2,
      capture_status: cookie.value == null ? 'fresh' : 'recovered_invalid',
      omitted_fields: [...CAMPAIGN_FIELDS, 'gclid', 'fbclid']
        .filter(key => query[key] != null && typeof query[key] !== 'string'),
    })
    attribution.value = snapshot
    cookie.value = snapshot
  }

  /**
   * The plain first-touch payload to attach to a sign-up request, or null.
   */
  function getPayload() {
    if (!hasAcquisition(attribution.value)) return null

    const marketing = marketingAllowed.value

    return {
      ...cleanSnapshot({
        ...attribution.value,
        fbp: marketing ? (attribution.value.fbp || readBrowserCookie('_fbp')) : null,
        fbc: marketing ? (attribution.value.fbc || readBrowserCookie('_fbc')) : null,
      }),
      marketing_consent: marketing,
    }
  }

  return { attribution, captureFirstTouch, getPayload }
}
