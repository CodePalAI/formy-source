import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

/**
 * useAttribution records a single first-touch snapshot in a cookie the very
 * first time a visitor lands — for every channel, not just UTM-tagged ones.
 * These tests stub Nuxt's auto-imported useCookie so we can assert the
 * capture/no-overwrite behaviour without a full Nuxt runtime.
 */
const cookieStore = { value: null as unknown }
const state = { value: null as unknown }
const marketingAllowed = { value: true }

vi.stubGlobal('useCookie', () => cookieStore)
vi.stubGlobal('useState', () => state)
vi.stubGlobal('useCookieConsent', () => ({ marketingAllowed }))
// import.meta.server must be false so capture runs.
vi.stubGlobal('navigator', { language: 'he-IL' })
const browserDocument = {
  referrer: 'https://www.google.com/',
  cookie: '_fbp=fb.1.1753005600000.123456789; _fbc=fb.1.1753005600000.meta-click-123',
}
vi.stubGlobal('document', browserDocument)
vi.stubGlobal('window', { location: { pathname: '/features/x' }, screen: { width: 1440, height: 900 } })

const { useAttribution } = await import('../../composables/useAttribution.js')

describe('useAttribution', () => {
  beforeEach(() => {
    cookieStore.value = null
    state.value = null
    marketingAllowed.value = true
    browserDocument.referrer = 'https://www.google.com/'
    browserDocument.cookie = '_fbp=fb.1.1753005600000.123456789; _fbc=fb.1.1753005600000.meta-click-123'
  })

  afterEach(() => vi.restoreAllMocks())

  it('captures a first-touch snapshot with utm + referrer', () => {
    const { captureFirstTouch, getPayload } = useAttribution()
    captureFirstTouch({ path: '/features/digital-signature', query: { utm_source: 'google', utm_medium: 'cpc' } })

    const payload = getPayload()
    expect(payload).not.toBeNull()
    expect(payload.landing_page).toBe('/features/digital-signature')
    expect(payload.utm_source).toBe('google')
    expect(payload.utm_medium).toBe('cpc')
    expect(payload.referrer).toBe('https://www.google.com/')
    expect(payload.fbp).toBe('fb.1.1753005600000.123456789')
    expect(payload.fbc).toBe('fb.1.1753005600000.meta-click-123')
    expect(payload.marketing_consent).toBe(true)
    expect(payload.captured_at).toBeTypeOf('string')
  })

  it('does not overwrite an existing first-touch', () => {
    cookieStore.value = { landing_page: '/original', captured_at: '2020-01-01T00:00:00.000Z' }
    const { captureFirstTouch, getPayload } = useAttribution()
    captureFirstTouch({ path: '/second-visit', query: { utm_source: 'facebook' } })

    expect(getPayload().landing_page).toBe('/original')
  })

  it('captures first-touch without marketing consent, but withholds the Meta ids', () => {
    marketingAllowed.value = false
    const { captureFirstTouch, getPayload } = useAttribution()

    captureFirstTouch({ path: '/pricing', query: { utm_source: 'facebook', utm_medium: 'social' } })

    // First-party attribution is recorded regardless of the cookie banner:
    // it is only ever read by our own admin dashboard.
    expect(cookieStore.value).not.toBeNull()

    const payload = getPayload()
    expect(payload).not.toBeNull()
    expect(payload.landing_page).toBe('/pricing')
    expect(payload.utm_source).toBe('facebook')
    expect(payload.utm_medium).toBe('social')
    expect(payload.referrer).toBe('https://www.google.com/')
    expect(payload.marketing_consent).toBe(false)

    // The third-party advertising identifiers stay behind consent.
    expect(payload.fbp).toBeNull()
    expect(payload.fbc).toBeNull()
  })

  it('attaches the Meta ids once consent is granted after first touch', () => {
    marketingAllowed.value = false
    const { captureFirstTouch } = useAttribution()
    captureFirstTouch({ path: '/pricing', query: {} })

    marketingAllowed.value = true
    const payload = useAttribution().getPayload()

    expect(payload.fbp).toBe('fb.1.1753005600000.123456789')
    expect(payload.fbc).toBe('fb.1.1753005600000.meta-click-123')
    expect(payload.marketing_consent).toBe(true)
  })

  it('returns null when there is no first touch at all', () => {
    const { getPayload } = useAttribution()

    expect(getPayload()).toBeNull()
  })

  it.each([{}, [], 'malformed', { marketing_consent: false }])('recovers invalid cookies without pretending to recover the lost visit: %j', (value) => {
    cookieStore.value = value
    const attribution = useAttribution()
    expect(attribution.getPayload()).toBeNull()
    attribution.captureFirstTouch({ path: '/login', query: {} })
    expect(attribution.getPayload()).toMatchObject({
      landing_page: '/login', capture_version: 2, capture_status: 'recovered_invalid',
    })
  })

  it('preserves old partial and future-version snapshots rather than recapturing', () => {
    const prior = { utm_source: 'newsletter', captured_at: '2020-01-01T00:00:00Z', capture_version: 99 }
    cookieStore.value = prior
    const attribution = useAttribution()
    attribution.captureFirstTouch({ path: '/register', query: { utm_source: 'google' } })
    expect(cookieStore.value).toBe(prior)
    expect(attribution.getPayload()).toMatchObject(prior)
  })

  it('does not overwrite an old valid landing solely because it exceeds the new budget', () => {
    const prior = { landing_page: '/long/' + 'a'.repeat(1000), captured_at: '2020-01-01T00:00:00Z' }
    cookieStore.value = prior
    const attribution = useAttribution()
    attribution.captureFirstTouch({ path: '/register', query: {} })
    expect(cookieStore.value).toBe(prior)
    expect(attribution.getPayload().captured_at).toBe(prior.captured_at)
    expect(attribution.getPayload().omitted_fields).toContain('landing_page')
  })

  it('keeps the first capture for independent callers before cookie persistence', () => {
    vi.stubGlobal('useCookie', () => ({ value: null }))
    useAttribution().captureFirstTouch({ path: '/first', query: {} })
    const second = useAttribution()
    second.captureFirstTouch({ path: '/register', query: { utm_source: 'second' } })
    expect(second.getPayload().landing_page).toBe('/first')
    vi.stubGlobal('useCookie', () => cookieStore)
  })

  it('never promotes a direct first visit into an internal campaign or a later paid visit', () => {
    browserDocument.referrer = ''
    const attribution = useAttribution()
    attribution.captureFirstTouch({ path: '/', query: {} })
    const first = attribution.getPayload()
    attribution.captureFirstTouch({ path: '/register', query: { ref: 'pricing-cta', utm_source: 'google', utm_medium: 'cpc' } })
    expect(attribution.getPayload()).toEqual(first)
    expect(first.referrer).toBeNull()
  })

  it('withholds identifiers after marketing consent is revoked without mutating the original cookie', () => {
    const attribution = useAttribution()
    attribution.captureFirstTouch({ path: '/', query: {} })
    marketingAllowed.value = false
    expect(attribution.getPayload()).toMatchObject({ fbp: null, fbc: null, marketing_consent: false })
    expect(cookieStore.value).toMatchObject({ fbp: 'fb.1.1753005600000.123456789' })
  })

  it('ignores malformed optional advertising cookies without interrupting capture or request preparation', () => {
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {})
    browserDocument.cookie = '_fbp=%E0%A4%A; _fbc=%broken'
    const attribution = useAttribution()
    expect(() => attribution.captureFirstTouch({ path: '/register', query: {} })).not.toThrow()
    expect(attribution.getPayload()).toMatchObject({ landing_page: '/register', fbp: null, fbc: null })
    expect(warning).toHaveBeenCalledWith('Attribution ignored an invalid advertising cookie encoding.')
    expect(JSON.stringify(warning.mock.calls)).not.toContain('%E0')
  })

  it('bounds encoded multilingual payloads and reports omitted fields without truncating click identifiers', () => {
    const attribution = useAttribution()
    attribution.captureFirstTouch({
      path: '/pricing',
      query: Object.fromEntries(['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'gclid']
        .map(key => [key, '\u05d0'.repeat(1000)])),
    })
    expect('formy_attribution='.length + encodeURIComponent(JSON.stringify(cookieStore.value)).length + 128)
      .toBeLessThanOrEqual(3800)
    expect(attribution.getPayload().gclid).toBeNull()
    expect(attribution.getPayload().omitted_fields).toContain('gclid')
    expect(attribution.getPayload().captured_at).toBeTypeOf('string')
  })

  it('redacts credential paths and strips referrer query, userinfo and fragment before storing', () => {
    browserDocument.referrer = 'https://user:password@example.com/password/reset/secret?email=private@example.test&code=secret#access_token=secret'
    const attribution = useAttribution()
    attribution.captureFirstTouch({ path: '/password%2Freset/secret', query: { code: 'secret' } })
    expect(attribution.getPayload().landing_page).toBe('/password/reset/[redacted]')
    expect(attribution.getPayload().referrer).toBe('https://example.com/password/reset/[redacted]')
    expect(JSON.stringify(cookieStore.value)).not.toMatch(/secret|private@example|user:/)
  })

  it('drops non-string query values and accepts the genuine Google app referrer', () => {
    browserDocument.referrer = 'android-app://com.google.android.googlequicksearchbox/'
    const attribution = useAttribution()
    attribution.captureFirstTouch({ path: '/register', query: { utm_source: ['google', 'facebook'] } })
    expect(attribution.getPayload()).toMatchObject({
      utm_source: null, referrer: document.referrer, omitted_fields: ['utm_source'],
    })
  })
})
