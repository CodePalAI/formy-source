import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

describe('GTM runtime configuration', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.stubEnv('NUXT_PUBLIC_GTM_ID', undefined)
    vi.stubEnv('NUXT_PUBLIC_GTM_CODE', undefined)
    vi.stubEnv('NUXT_PUBLIC_GOOGLE_ADS_ID', undefined)
    vi.stubEnv('NUXT_PUBLIC_GOOGLE_ANALYTICS_ID', undefined)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('defaults to the new container without enabling automatic loading', async () => {
    const { default: config } = await import('../../runtimeConfig.js')

    expect(config.public.gtm).toEqual({
      id: 'GTM-MDCVFD5G',
      enabled: false,
      enableRouterSync: false,
    })

  })

  it('pairs the production container with the original GA4 destination', async () => {
    const { default: config } = await import('../../runtimeConfig.js')
    expect(config.public.googleAnalytics.id).toBe('G-YWJHPS5RTT')
  })

  it('accepts the environment variable matching the Nuxt runtime key', async () => {
    vi.stubEnv('NUXT_PUBLIC_GTM_ID', 'GTM-CUSTOM123')

    const { default: config } = await import('../../runtimeConfig.js')

    expect(config.public.gtm.id).toBe('GTM-CUSTOM123')
  })

  it('preserves the legacy build-time override', async () => {
    vi.stubEnv('NUXT_PUBLIC_GTM_CODE', 'GTM-LEGACY123')

    const { default: config } = await import('../../runtimeConfig.js')

    expect(config.public.gtm.id).toBe('GTM-LEGACY123')
  })

  it('prefers the matching runtime variable over the legacy override', async () => {
    vi.stubEnv('NUXT_PUBLIC_GTM_ID', 'GTM-CUSTOM123')
    vi.stubEnv('NUXT_PUBLIC_GTM_CODE', 'GTM-LEGACY123')

    const { default: config } = await import('../../runtimeConfig.js')

    expect(config.public.gtm.id).toBe('GTM-CUSTOM123')
  })

  it('does not configure Google Ads without an explicit destination', async () => {
    const { default: config } = await import('../../runtimeConfig.js')

    expect(config.public.googleAds.id).toBeNull()
  })

  it('accepts the Google Ads destination through its runtime environment key', async () => {
    vi.stubEnv('NUXT_PUBLIC_GOOGLE_ADS_ID', 'AW-18437545798')

    const { default: config } = await import('../../runtimeConfig.js')

    expect(config.public.googleAds.id).toBe('AW-18437545798')
  })
})
