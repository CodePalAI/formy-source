import { describe, expect, it } from 'vitest'
import {
  FORM_TRACKING_CONSENT_VERSION,
  TRACKING_PROVIDER_LABELS,
  buildTrackingConsent,
  isSupportedTrackingProvider,
  normalizeTrackingConsent,
  readTrackingConsent,
  shouldAskForTrackingConsent,
  shouldRunOwnerTracking,
  trackingConsentStorageKey,
  writeTrackingConsent,
} from '../../lib/privacy/form-tracking-consent.js'

const FORM_ID = 42

const granted = {
  version: FORM_TRACKING_CONSENT_VERSION,
  form_id: String(FORM_ID),
  granted: true,
  updated_at: '2026-07-20T12:00:00.000Z',
}

function memoryStorage(seed: Record<string, string> = {}) {
  const store = new Map(Object.entries(seed))
  return {
    getItem: (key: string) => (store.has(key) ? store.get(key)! : null),
    setItem: (key: string, value: string) => void store.set(key, value),
    store,
  }
}

describe('form tracking consent record', () => {
  it('accepts only the current version, a real boolean, and this form', () => {
    expect(normalizeTrackingConsent(granted, FORM_ID)).toEqual(granted)
    expect(normalizeTrackingConsent({ ...granted, version: 2 }, FORM_ID)).toBeNull()
    expect(normalizeTrackingConsent({ ...granted, granted: 'yes' }, FORM_ID)).toBeNull()
    expect(normalizeTrackingConsent({ ...granted, form_id: '43' }, FORM_ID)).toBeNull()
    expect(normalizeTrackingConsent(null, FORM_ID)).toBeNull()
    expect(normalizeTrackingConsent('true', FORM_ID)).toBeNull()
  })

  it('keeps a decline as a decision rather than an absence', () => {
    const declined = { ...granted, granted: false }
    expect(normalizeTrackingConsent(declined, FORM_ID)).toEqual(declined)
  })

  it('scopes storage per form and refuses an unidentified form', () => {
    expect(trackingConsentStorageKey(FORM_ID)).toBe('formy_form_tracking_consent:42')
    expect(trackingConsentStorageKey('')).toBeNull()
    expect(trackingConsentStorageKey(null)).toBeNull()
    expect(trackingConsentStorageKey(undefined)).toBeNull()
  })

  it('builds a versioned, form-scoped record and coerces granted to a boolean', () => {
    const record = buildTrackingConsent(FORM_ID, 'truthy' as unknown as boolean)
    expect(record.granted).toBe(false)
    expect(record.version).toBe(FORM_TRACKING_CONSENT_VERSION)
    expect(record.form_id).toBe('42')
  })
})

describe('form tracking consent storage', () => {
  it('round-trips a decision', () => {
    const storage = memoryStorage()
    writeTrackingConsent(storage, FORM_ID, true)
    expect(readTrackingConsent(storage, FORM_ID)?.granted).toBe(true)
  })

  it('fails closed on malformed, foreign or missing entries', () => {
    const key = trackingConsentStorageKey(FORM_ID)!
    expect(readTrackingConsent(memoryStorage({ [key]: 'not json' }), FORM_ID)).toBeNull()
    expect(readTrackingConsent(memoryStorage(), FORM_ID)).toBeNull()
    expect(readTrackingConsent(null, FORM_ID)).toBeNull()

    // A record written for another form must not authorize this one.
    const foreign = memoryStorage({ [key]: JSON.stringify({ ...granted, form_id: '999' }) })
    expect(readTrackingConsent(foreign, FORM_ID)).toBeNull()
  })

  it('survives a blocked or full store without breaking the form', () => {
    const blocked = {
      getItem: () => null,
      setItem: () => {
        throw new DOMException('QuotaExceededError')
      },
    }
    expect(() => writeTrackingConsent(blocked, FORM_ID, true)).not.toThrow()
    expect(writeTrackingConsent(blocked, FORM_ID, true)?.granted).toBe(true)
  })
})

describe('owner tracking gate', () => {
  it('runs only on an explicit yes for a supported provider', () => {
    expect(shouldRunOwnerTracking({ provider: 'meta_pixel', consent: granted })).toBe(true)
    expect(shouldRunOwnerTracking({ provider: 'meta_pixel', consent: { ...granted, granted: false } })).toBe(false)
    expect(shouldRunOwnerTracking({ provider: 'meta_pixel', consent: null })).toBe(false)
    expect(shouldRunOwnerTracking({ provider: 'unknown_tool', consent: granted })).toBe(false)
    expect(shouldRunOwnerTracking({})).toBe(false)
  })

  it('never runs inside an embed, even with consent on record', () => {
    expect(shouldRunOwnerTracking({ provider: 'meta_pixel', consent: granted, embedded: true })).toBe(false)
  })

  it('asks once, and only where asking is fair and meaningful', () => {
    expect(shouldAskForTrackingConsent({ provider: 'gtm', consent: null })).toBe(true)
    expect(shouldAskForTrackingConsent({ provider: 'gtm', consent: granted })).toBe(false)
    expect(shouldAskForTrackingConsent({ provider: 'gtm', consent: { ...granted, granted: false } })).toBe(false)
    expect(shouldAskForTrackingConsent({ provider: 'gtm', consent: null, embedded: true })).toBe(false)
    expect(shouldAskForTrackingConsent({ provider: null, consent: null })).toBe(false)
  })

  it('covers every provider the script component can inject', () => {
    // If a provider is added to FormAnalyticsScript without a label here, it
    // has no prompt, so it can never be consented to — and must never run.
    expect(Object.keys(TRACKING_PROVIDER_LABELS).sort()).toEqual([
      'google_analytics',
      'gtm',
      'meta_pixel',
    ])
    Object.keys(TRACKING_PROVIDER_LABELS).forEach((provider) => {
      expect(isSupportedTrackingProvider(provider)).toBe(true)
    })
    expect(isSupportedTrackingProvider('hotjar')).toBe(false)
  })

  describe('when the browser has no storage at all', () => {
    // iOS Safari with "Block All Cookies" throws from the `localStorage`
    // getter itself, so the component hands us `undefined` — see
    // `lib/browser/safe-storage`. Everything still has to work.

    it('still honours a decision, so Accept is not a button that does nothing', () => {
      const record = writeTrackingConsent(undefined, 'form-1', true)

      expect(record?.granted).toBe(true)
      expect(shouldRunOwnerTracking({ provider: 'meta_pixel', consent: record })).toBe(true)
    })

    it('keeps a decline a decline', () => {
      const record = writeTrackingConsent(undefined, 'form-1', false)

      expect(record?.granted).toBe(false)
      expect(shouldRunOwnerTracking({ provider: 'meta_pixel', consent: record })).toBe(false)
    })

    it('has nothing to read back, so the next visit asks again', () => {
      expect(readTrackingConsent(undefined, 'form-1')).toBeNull()
      expect(shouldAskForTrackingConsent({ provider: 'meta_pixel', consent: null })).toBe(true)
    })
  })
})
