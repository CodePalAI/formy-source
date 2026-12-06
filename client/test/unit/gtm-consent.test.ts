import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, effectScope, nextTick, ref, watch } from 'vue'

type ConsentPayload = Record<string, string>
type ScriptStub = {
  id: string
  async: boolean
  src: string
  onerror: (() => void) | null
  remove: () => void
}

const analytics = ref(false)
const marketing = ref(false)
const dataLayer: IArguments[] = []
const gtmEnable = vi.fn()
const route = { name: 'index', path: '/', query: {} }
const scripts = new Map<string, ScriptStub>()
const appendScript = vi.fn((script: ScriptStub) => {
  scripts.set(script.id, script)
  return script
})
let googleAdsId: string | null = null
let isIframe = false
let pluginScope: ReturnType<typeof effectScope> | null = null
let afterEachHandler: ((to: { name: string }) => void) | null = null
let beforeEachHandler: ((to: { name: string }) => void) | null = null
let mountedHandler: (() => void) | null = null

vi.mock('../../composables/useProductAnalytics.js', () => ({
  useProductAnalyticsContext: () => computed(() => ({
    allowed: analytics.value && !isIframe,
    actorId: null,
    epoch: 1,
  })),
}))

vi.stubGlobal('defineNuxtPlugin', (setup: unknown) => setup)
vi.stubGlobal('watch', watch)
vi.stubGlobal('useRuntimeConfig', () => ({
  public: {
    env: 'production',
    gtm: { id: 'GTM-TEST123' },
    googleAnalytics: { id: 'G-YWJHPS5RTT' },
    googleAds: { id: googleAdsId },
  },
}))
vi.stubGlobal('useRoute', () => route)
vi.stubGlobal('useRouter', () => ({
  currentRoute: { value: route },
  beforeEach: (fn: (to: { name: string }) => void) => {
    beforeEachHandler = fn
    return () => {}
  },
  afterEach: (fn: (to: { name: string }) => void) => {
    afterEachHandler = fn
    return () => {}
  },
}))
vi.stubGlobal('useIsIframe', () => isIframe)
vi.stubGlobal('useGtm', () => ({ enable: gtmEnable }))
vi.stubGlobal('useCookieConsent', () => ({
  analyticsAllowed: computed(() => analytics.value),
  marketingAllowed: computed(() => marketing.value),
}))
vi.stubGlobal('document', {
  getElementById: (id: string) => scripts.get(id) || null,
  createElement: () => {
    const script: ScriptStub = {
      id: '',
      async: false,
      src: '',
      onerror: null,
      remove: () => { scripts.delete(script.id) },
    }
    return script
  },
  head: { appendChild: appendScript },
})

async function runPlugin() {
  vi.resetModules()
  const plugin = (await import('../../plugins/gtm.client.js')).default
  pluginScope = effectScope()
  pluginScope.run(() => plugin({
    hook: (_name: string, fn: () => void) => { mountedHandler = fn },
  }))
}

function consentCall(kind: 'default' | 'update'): ConsentPayload | undefined {
  const matches = dataLayer.filter((entry) => entry[0] === 'consent' && entry[1] === kind)
  return matches.length ? (matches[matches.length - 1][2] as ConsentPayload) : undefined
}

describe('gtm consent mode', () => {
  beforeEach(() => {
    dataLayer.splice(0)
    gtmEnable.mockReset()
    appendScript.mockClear()
    scripts.clear()
    googleAdsId = null
    isIframe = false
    vi.stubGlobal('window', { dataLayer, location: { hostname: 'formy.co.il' } })
    analytics.value = false
    marketing.value = false
    route.name = 'index'
    route.path = '/'
    afterEachHandler = null
    beforeEachHandler = null
    mountedHandler = null
  })

  afterEach(() => {
    pluginScope?.stop()
    vi.restoreAllMocks()
  })

  it('denies every measurement signal before a choice is made', async () => {
    await runPlugin()

    expect(consentCall('default')).toMatchObject({
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
      analytics_storage: 'denied',
    })

    expect(gtmEnable).toHaveBeenLastCalledWith(false)
  })

  it('does not emit GA4 events before application/auth hydration is finished', async () => {
    analytics.value = true
    await runPlugin()
    expect(window['ga-disable-G-YWJHPS5RTT']).toBe(true)

    mountedHandler?.()
    expect(window['ga-disable-G-YWJHPS5RTT']).toBe(false)
    expect(dataLayer.filter(entry => entry['event'] === 'formy_analytics_event')).toHaveLength(1)
  })

  it('applies a late analytics grant before dispatching the first measured page', async () => {
    await runPlugin()
    mountedHandler?.()
    analytics.value = true

    const grant = dataLayer.findIndex(entry =>
      entry[0] === 'consent' && entry[1] === 'update' && entry[2].analytics_storage === 'granted')
    const page = dataLayer.findIndex(entry => entry['event'] === 'formy_analytics_event')
    expect(grant).toBeGreaterThan(-1)
    expect(page).toBeGreaterThan(grant)
  })

  it('disables GA4 before the browser navigates onto a respondent page', async () => {
    analytics.value = true
    marketing.value = true
    await runPlugin()
    mountedHandler?.()
    beforeEachHandler?.({ name: 'forms-slug' })
    expect(window['ga-disable-G-YWJHPS5RTT']).toBe(true)
    expect(consentCall('update')?.analytics_storage).toBe('denied')
    expect(consentCall('update')?.ad_storage).toBe('denied')
  })

  it('never loads the container or the ads tag when the document opens on a credential route', async () => {
    googleAdsId = 'AW-123456789'
    analytics.value = true
    marketing.value = true
    route.path = '/evidence/copies/copy-token'
    await runPlugin()
    mountedHandler?.()

    expect(gtmEnable).not.toHaveBeenCalledWith(true)
    expect(appendScript).not.toHaveBeenCalled()
    expect(consentCall('update')?.analytics_storage).toBe('denied')
    expect(dataLayer.filter(entry => entry['event'] === 'formy_analytics_event')).toHaveLength(0)
  })

  it('does not enable the GA4 destination with marketing-only consent', async () => {
    marketing.value = true
    await runPlugin()
    mountedHandler?.()
    expect(window['ga-disable-G-YWJHPS5RTT']).toBe(true)
    expect(dataLayer.filter(entry => entry['event'] === 'formy_analytics_event')).toHaveLength(0)
    expect(gtmEnable).toHaveBeenLastCalledWith(true)
  })

  it('grants ad storage once marketing consent is given', async () => {
    analytics.value = true
    marketing.value = true
    await runPlugin()

    expect(consentCall('update')).toMatchObject({
      ad_storage: 'granted',
      ad_user_data: 'granted',
      ad_personalization: 'granted',
      analytics_storage: 'granted',
    })
    expect(gtmEnable).toHaveBeenLastCalledWith(true)
  })

  it('keeps ad storage denied when only analytics is accepted', async () => {
    analytics.value = true
    await runPlugin()

    expect(consentCall('update')).toMatchObject({
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
      analytics_storage: 'granted',
    })
    expect(gtmEnable).toHaveBeenLastCalledWith(true)
  })

  it('loads the container for marketing-only consent so ad tags can fire', async () => {
    marketing.value = true
    await runPlugin()

    expect(consentCall('update')).toMatchObject({
      ad_storage: 'granted',
      analytics_storage: 'denied',
    })
    expect(gtmEnable).toHaveBeenLastCalledWith(true)
  })

  it('measures nothing on a public form page even with full consent', async () => {
    analytics.value = true
    marketing.value = true
    route.name = 'forms-slug'
    await runPlugin()

    expect(consentCall('update')).toMatchObject({
      ad_storage: 'denied',
      analytics_storage: 'denied',
    })
    expect(gtmEnable).toHaveBeenLastCalledWith(false)
  })

  it('revokes consent when navigating into a public form', async () => {
    analytics.value = true
    marketing.value = true
    await runPlugin()
    expect(gtmEnable).toHaveBeenLastCalledWith(true)

    afterEachHandler?.({ name: 'forms-slug' })

    expect(consentCall('update')).toMatchObject({
      ad_storage: 'denied',
      analytics_storage: 'denied',
    })
    expect(gtmEnable).toHaveBeenLastCalledWith(false)
  })

  it('restores consent when navigating back out of a public form', async () => {
    analytics.value = true
    marketing.value = true
    route.name = 'forms-slug'
    await runPlugin()

    afterEachHandler?.({ name: 'pricing' })

    expect(consentCall('update')).toMatchObject({
      ad_storage: 'granted',
      analytics_storage: 'granted',
    })
    expect(gtmEnable).toHaveBeenLastCalledWith(true)
  })

  it('does not load an Ads tag when no destination is configured', async () => {
    marketing.value = true
    await runPlugin()

    expect(appendScript).not.toHaveBeenCalled()
  })

  it('does not load Ads before a consent decision or for analytics-only consent', async () => {
    googleAdsId = 'AW-18437545798'
    await runPlugin()
    expect(appendScript).not.toHaveBeenCalled()

    analytics.value = true
    await nextTick()

    expect(appendScript).not.toHaveBeenCalled()
    expect(consentCall('update')?.ad_storage).toBe('denied')
  })

  it('loads and configures the Ads tag after marketing consent', async () => {
    googleAdsId = 'AW-18437545798'
    await runPlugin()

    marketing.value = true
    await nextTick()

    expect(scripts.get('formy-google-ads-tag')).toMatchObject({
      async: true,
      src: 'https://www.googletagmanager.com/gtag/js?id=AW-18437545798',
    })
    const configEntry = dataLayer.find((entry) => entry[0] === 'config' && entry[1] === googleAdsId)
    expect(configEntry?.[2]).toEqual({ allow_enhanced_conversions: false })
    const grantIndex = dataLayer.findIndex((entry) =>
      entry[0] === 'consent' && entry[1] === 'update' && entry[2].ad_storage === 'granted',
    )
    const configIndex = dataLayer.findIndex((entry) => entry[0] === 'config')
    expect(configIndex).toBeGreaterThan(grantIndex)
  })

  it('does not duplicate the Ads script or configuration after navigation or renewed consent', async () => {
    googleAdsId = 'AW-18437545798'
    marketing.value = true
    await runPlugin()

    afterEachHandler?.({ name: 'pricing' })
    marketing.value = false
    await nextTick()
    expect(consentCall('update')?.ad_storage).toBe('denied')

    marketing.value = true
    await nextTick()

    expect(appendScript).toHaveBeenCalledTimes(1)
    expect(dataLayer.filter((entry) => entry[0] === 'config')).toHaveLength(1)
  })

  it('waits until leaving a public form before loading Ads', async () => {
    googleAdsId = 'AW-18437545798'
    marketing.value = true
    route.name = 'forms-slug'
    await runPlugin()
    expect(appendScript).not.toHaveBeenCalled()

    afterEachHandler?.({ name: 'pricing' })

    expect(appendScript).toHaveBeenCalledTimes(1)
    expect(consentCall('update')?.ad_storage).toBe('granted')
  })

  it('does not initialize Ads inside an iframe', async () => {
    googleAdsId = 'AW-18437545798'
    marketing.value = true
    isIframe = true
    await runPlugin()

    expect(appendScript).not.toHaveBeenCalled()
    expect(dataLayer.some((entry) => entry[0] === 'config')).toBe(false)
  })

  it('reports a failed script load and retries without duplicate configuration', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    googleAdsId = 'AW-18437545798'
    marketing.value = true
    await runPlugin()

    scripts.get('formy-google-ads-tag')?.onerror?.()

    expect(error).toHaveBeenCalledWith(expect.stringContaining('[Google Ads] Failed to load'))
    expect(scripts.has('formy-google-ads-tag')).toBe(false)

    afterEachHandler?.({ name: 'pricing' })

    expect(appendScript).toHaveBeenCalledTimes(2)
    expect(dataLayer.filter((entry) => entry[0] === 'config')).toHaveLength(1)
  })
})
