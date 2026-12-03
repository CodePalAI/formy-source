import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { useCookieConsent } from '../../composables/useCookieConsent.js'
import {
  COOKIE_CONSENT_NAME,
  cookieConsentChanged,
  marketingConsentHeader,
  normalizeCookieConsent,
  readCookieConsent,
} from '../../lib/privacy/cookie-consent.js'

const granted = {
  version: 1,
  analytics: true,
  marketing: true,
  updated_at: '2026-07-20T12:00:00.000Z',
}

describe('cookie consent contract', () => {
  it('normalizes the current version and rejects malformed values', () => {
    expect(normalizeCookieConsent(granted)).toEqual(granted)
    expect(normalizeCookieConsent({ ...granted, version: 2 })).toBeNull()
    expect(normalizeCookieConsent({ ...granted, marketing: 'yes' })).toBeNull()
  })

  it('reads Nuxt JSON cookies and fails closed', () => {
    const encoded = encodeURIComponent(JSON.stringify(granted))
    expect(readCookieConsent(`other=1; ${COOKIE_CONSENT_NAME}=${encoded}`)).toEqual(granted)
    expect(readCookieConsent(`${COOKIE_CONSENT_NAME}=broken`)).toBeNull()
    expect(readCookieConsent('')).toBeNull()
  })

  it('emits a denied server header until marketing is explicitly allowed', () => {
    expect(marketingConsentHeader(granted)).toBe('granted')
    expect(marketingConsentHeader({ ...granted, marketing: false })).toBe('denied')
    expect(marketingConsentHeader(null)).toBe('denied')
  })

  it('reloads only when an existing category choice changes', () => {
    expect(cookieConsentChanged(null, { analytics: true, marketing: true })).toBe(false)
    expect(cookieConsentChanged(granted, { analytics: true, marketing: true })).toBe(false)
    expect(cookieConsentChanged(granted, { analytics: false, marketing: true })).toBe(true)
    expect(cookieConsentChanged(granted, { analytics: true, marketing: false })).toBe(true)
  })
})

describe('marketing cookie cleanup', () => {
  const marketingCookies = ['_fbp', '_fbc', '_gcl_au', '_gcl_aw', '_gac_UA_123']
  let cookieWrites: string[]

  beforeEach(() => {
    cookieWrites = []
    vi.stubGlobal('useCookie', () => ref(granted))
    vi.stubGlobal('useState', (_key: string, initialize: () => unknown) => ref(initialize()))
    vi.stubGlobal('window', { location: { hostname: 'formy.co.il' } })
    vi.stubGlobal('document', {
      get cookie() {
        return [...marketingCookies, '_ga', 'formy_attribution', COOKIE_CONSENT_NAME]
          .map((name) => `${name}=test`)
          .join('; ')
      },
      set cookie(value: string) {
        cookieWrites.push(value)
      },
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('removes Google and Meta advertising cookies without removing analytics or first-party attribution', () => {
    const consent = useCookieConsent()

    consent.save({ analytics: true, marketing: false })

    expect(cookieWrites).toEqual(marketingCookies.flatMap((name) => [
      `${name}=; Max-Age=0; path=/; SameSite=Lax`,
      `${name}=; Max-Age=0; path=/; domain=formy.co.il; SameSite=Lax`,
    ]))
    expect(consent.requestHeader.value).toBe('denied')
  })

  it('preserves advertising cookies while marketing consent remains granted', () => {
    const consent = useCookieConsent()

    consent.save({ analytics: true, marketing: true })

    expect(cookieWrites).toEqual([])
    expect(consent.requestHeader.value).toBe('granted')
  })
})