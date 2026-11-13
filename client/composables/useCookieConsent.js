import { computed } from 'vue'
import {
  COOKIE_CONSENT_NAME,
  COOKIE_CONSENT_VERSION,
  COOKIE_PREFERENCES_EVENT,
  marketingConsentHeader,
  normalizeCookieConsent,
} from '../lib/privacy/cookie-consent.js'

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365
const ANALYTICS_COOKIE_PREFIXES = ['_ga', '_gid', '_gat', '_clck', '_clsk', 'ph_', 'amp_']
// Only the third-party advertising identifiers. `formy_attribution` is
// deliberately absent: it is a first-party record of which of our own pages a
// visitor landed on, read only by our own admin dashboard, so declining
// marketing must not erase it (see composables/useAttribution.js).
const MARKETING_COOKIE_PREFIXES = ['_fbp', '_fbc', '_gcl_', '_gac_']

function clearCookiesByPrefix(prefixes) {
  if (import.meta.server || typeof document.cookie !== 'string') return

  const hostname = window.location.hostname
  const names = document.cookie
    .split(';')
    .map((entry) => decodeURIComponent(entry.split('=')[0]?.trim() || ''))
    .filter((name) => prefixes.some((prefix) => name === prefix || name.startsWith(prefix)))

  for (const name of names) {
    const encodedName = encodeURIComponent(name)
    document.cookie = `${encodedName}=; Max-Age=0; path=/; SameSite=Lax`
    document.cookie = `${encodedName}=; Max-Age=0; path=/; domain=${hostname}; SameSite=Lax`
  }
}

export function useCookieConsent() {
  const cookie = useCookie(COOKIE_CONSENT_NAME, {
    maxAge: ONE_YEAR_SECONDS,
    sameSite: 'lax',
    path: '/',
    default: () => null,
  })
  const preferences = useState('formy-cookie-consent', () => normalizeCookieConsent(cookie.value))
  const preferencesOpen = useState('formy-cookie-preferences-open', () => false)

  const stored = normalizeCookieConsent(cookie.value)
  if (!preferences.value && stored) preferences.value = stored

  const hasDecision = computed(() => preferences.value !== null)
  const analyticsAllowed = computed(() => preferences.value?.analytics === true)
  const marketingAllowed = computed(() => preferences.value?.marketing === true)
  const requestHeader = computed(() => marketingConsentHeader(preferences.value))

  function save({ analytics, marketing }) {
    const next = {
      version: COOKIE_CONSENT_VERSION,
      analytics: analytics === true,
      marketing: marketing === true,
      updated_at: new Date().toISOString(),
    }
    preferences.value = next
    cookie.value = next
    if (!next.analytics) clearCookiesByPrefix(ANALYTICS_COOKIE_PREFIXES)
    if (!next.marketing) clearCookiesByPrefix(MARKETING_COOKIE_PREFIXES)
    preferencesOpen.value = false
  }

  function acceptAll() {
    save({ analytics: true, marketing: true })
  }

  function acceptNecessaryOnly() {
    save({ analytics: false, marketing: false })
  }

  function openPreferences() {
    preferencesOpen.value = true
    if (import.meta.client) window.dispatchEvent(new CustomEvent(COOKIE_PREFERENCES_EVENT))
  }

  function closePreferences() {
    preferencesOpen.value = false
  }

  return {
    preferences,
    preferencesOpen,
    hasDecision,
    analyticsAllowed,
    marketingAllowed,
    requestHeader,
    save,
    acceptAll,
    acceptNecessaryOnly,
    openPreferences,
    closePreferences,
  }
}