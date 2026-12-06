// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick } from 'vue'
import { clearNuxtState, useCookie, useNuxtApp, useState } from '#app'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { useAttribution } from '../../composables/useAttribution.js'

mockNuxtImport('useCookieConsent', () => () => ({ marketingAllowed: { value: false } }))

describe('first-touch Nuxt cookie persistence', () => {
  let scope: ReturnType<typeof effectScope>

  function inApp<T>(callback: () => T) {
    return useNuxtApp().runWithContext(() => scope.run(callback))!
  }

  beforeEach(() => {
    scope = effectScope()
    vi.stubGlobal('useCookie', useCookie)
    vi.stubGlobal('useState', useState)
    vi.stubGlobal('useCookieConsent', () => ({ marketingAllowed: { value: false } }))
    clearNuxtState('formy-first-touch')
    document.cookie = 'formy_attribution=; Max-Age=0; Path=/'
    Object.defineProperty(document, 'referrer', { configurable: true, value: 'https://www.google.co.il/' })
  })

  afterEach(() => {
    scope.stop()
    vi.restoreAllMocks()
    clearNuxtState('formy-first-touch')
    document.cookie = 'formy_attribution=; Max-Age=0; Path=/'
  })

  it('demonstrates independent cookie refs and preserves attribution before their watcher flush', async () => {
    const first = inApp(() => useCookie<{ landing_page: string, captured_at: string }>('formy_attribution'))
    const second = inApp(() => useCookie('formy_attribution'))
    first.value = { landing_page: '/original', captured_at: '2020-01-01T00:00:00Z' }
    expect(second.value).toBeUndefined()
    await nextTick()

    const attribution = inApp(useAttribution)
    expect(attribution.getPayload().landing_page).toBe('/original')
    attribution.captureFirstTouch({ path: '/register', query: {} })
    expect(inApp(useAttribution).getPayload().captured_at).toBe('2020-01-01T00:00:00Z')
  })

  it('round-trips a bounded multilingual first touch through the actual Nuxt cookie serializer', async () => {
    const attribution = inApp(useAttribution)
    attribution.captureFirstTouch({ path: '/pricing', query: { utm_campaign: '\u05d0'.repeat(1000) } })
    const captured = attribution.getPayload()
    expect(inApp(useAttribution).getPayload()).toEqual(captured)
    await nextTick()

    const entry = document.cookie.split('; ').find(value => value.startsWith('formy_attribution='))
    expect(entry).toBeDefined()
    expect(entry!.length + 128).toBeLessThanOrEqual(3800)
    scope.stop()
    scope = effectScope()
    clearNuxtState('formy-first-touch')
    const restored = inApp(useAttribution)
    restored.captureFirstTouch({ path: '/register', query: { utm_source: 'replacement' } })
    expect(restored.getPayload()).toEqual(captured)
  })

  it('preserves same-app capture when cookie writes are refused, without promising hard-reload recovery', async () => {
    vi.spyOn(document, 'cookie', 'get').mockReturnValue('')
    vi.spyOn(document, 'cookie', 'set').mockImplementation(() => {})
    inApp(useAttribution).captureFirstTouch({ path: '/first', query: {} })
    await nextTick()
    expect(inApp(useAttribution).getPayload().landing_page).toBe('/first')
    expect(document.cookie).toBe('')

    scope.stop()
    scope = effectScope()
    clearNuxtState('formy-first-touch')
    expect(inApp(useAttribution).getPayload()).toBeNull()
  })

  it.each(['%E0%A4%A', '%7B%7D', '%5B%5D'])('recovers an unusable real Nuxt cookie as partial: %s', async (encoded) => {
    document.cookie = `formy_attribution=${encoded}; Path=/`
    const attribution = inApp(useAttribution)
    expect(attribution.getPayload()).toBeNull()
    attribution.captureFirstTouch({ path: '/login', query: {} })
    await nextTick()
    expect(attribution.getPayload()).toMatchObject({
      landing_page: '/login',
      capture_status: 'recovered_invalid',
    })
  })
})
