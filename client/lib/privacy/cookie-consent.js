export const COOKIE_CONSENT_NAME = 'formy_cookie_consent'
export const COOKIE_CONSENT_VERSION = 1
export const MARKETING_CONSENT_HEADER = 'x-formy-marketing-consent'
export const COOKIE_PREFERENCES_EVENT = 'formy:open-cookie-preferences'

export function normalizeCookieConsent(value) {
  if (!value || typeof value !== 'object') return null
  if (value.version !== COOKIE_CONSENT_VERSION) return null
  if (typeof value.analytics !== 'boolean' || typeof value.marketing !== 'boolean') return null

  return {
    version: COOKIE_CONSENT_VERSION,
    analytics: value.analytics,
    marketing: value.marketing,
    updated_at: typeof value.updated_at === 'string' ? value.updated_at : null,
  }
}

export function readCookieConsent(cookieHeader) {
  if (typeof cookieHeader !== 'string' || !cookieHeader) return null

  const prefix = `${encodeURIComponent(COOKIE_CONSENT_NAME)}=`
  const part = cookieHeader
    .split(';')
    .map((entry) => entry.trim())
    .find((entry) => entry.startsWith(prefix))
  if (!part) return null

  try {
    let decoded = decodeURIComponent(part.slice(prefix.length))
    if (decoded.startsWith('j:')) decoded = decoded.slice(2)
    return normalizeCookieConsent(JSON.parse(decoded))
  } catch {
    return null
  }
}

export function marketingConsentHeader(consent) {
  return normalizeCookieConsent(consent)?.marketing === true ? 'granted' : 'denied'
}

export function cookieConsentChanged(previous, next) {
  const normalizedPrevious = normalizeCookieConsent(previous)
  if (!normalizedPrevious) return false

  return normalizedPrevious.analytics !== (next?.analytics === true)
    || normalizedPrevious.marketing !== (next?.marketing === true)
}