import { beforeEach, describe, expect, it, vi } from 'vitest'
import { emailConsentApi } from '../../api/emailConsent.js'
import { emailPreferencesApi } from '../../api/emailPreferences.js'
import { opnFetch } from '../../composables/useOpnApi.js'

const fetchMock = vi.fn()

beforeEach(() => {
  fetchMock.mockReset().mockResolvedValue({})

  vi.stubGlobal('$fetch', fetchMock)
  vi.stubGlobal('opnFetch', opnFetch)
  vi.stubGlobal('useRuntimeConfig', () => ({
    apiSecret: '',
    privateApiBase: null,
    public: {
      apiBase: 'https://formy.co.il/api',
      appUrl: 'https://formy.co.il',
    },
  }))
  vi.stubGlobal('useCurrentActor', () => ({ token: { value: null } }))
  // The fetch layer asks whether this tab refuses the session's token (composables/useRefusedToken.js): it does not here
  vi.stubGlobal('useRefusedToken', () => ({ isRefused: { value: false } }))
  vi.stubGlobal('useCookie', () => ({ value: undefined }))
  vi.stubGlobal('useFeatureFlag', () => false)
})

function expectFetchUrl(expected: string) {
  expect(fetchMock).toHaveBeenCalledTimes(1)
  const [url, options] = fetchMock.mock.calls[0]

  expect(url).toBe(expected)
  expect(options).not.toHaveProperty('query')
}

describe('signed email API calls', () => {
  it('hands the raw unsubscribe query string to fetch without reserializing it', async () => {
    const rawSearch = '?category=nudge&email=a%2Bb%40c.co.il&signature=abc'

    await emailConsentApi.unsubscribe(rawSearch)

    expectFetchUrl(`/email/unsubscribe${rawSearch}`)
  })

  it('hands the raw resubscribe query string to fetch without reserializing it', async () => {
    const rawSearch = '?email=a%2Bb%40c.co.il&signature=abc'

    await emailConsentApi.resubscribe(rawSearch)

    expectFetchUrl(`/email/resubscribe${rawSearch}`)
  })

  it('uses the exact signed preferences URL for reads and writes', async () => {
    const rawSearch = '?email=a%2Bb%40c.co.il&signature=abc'

    await emailPreferencesApi.signed.get(rawSearch)
    expectFetchUrl(`/email/preferences${rawSearch}`)

    fetchMock.mockClear()

    await emailPreferencesApi.signed.update(rawSearch, { stop_all: true })

    expectFetchUrl(`/email/preferences${rawSearch}`)
    expect(fetchMock.mock.calls[0][1]).toMatchObject({
      method: 'POST',
      body: { stop_all: true },
    })
  })
})
