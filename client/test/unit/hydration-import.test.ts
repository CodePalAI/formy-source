import { afterEach, describe, expect, it, vi } from 'vitest'
import { isAutomatedClient } from '../../lib/browser/automated-client.js'
import { importDuringHydration } from '../../lib/browser/hydration-import.js'

const PERSON = {
  userAgent: 'Mozilla/5.0 (Linux; Android 14; CUBOT KingKong Power) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36',
  webdriver: false,
}
const GOOGLEBOT = {
  userAgent: 'Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.7390.122 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
  webdriver: false,
}
const INSPECTION_TOOL = {
  userAgent: 'Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.7390.122 Mobile Safari/537.36 (compatible; Google-InspectionTool/1.0;)',
  webdriver: false,
}
const AUTOMATION = { userAgent: PERSON.userAgent, webdriver: true }

const settles = (promise: Promise<unknown>) =>
  Promise.race([
    promise.then(() => 'resolved', () => 'rejected'),
    new Promise((resolve) => setTimeout(resolve, 20, 'pending')),
  ])

describe('isAutomatedClient', () => {
  it('recognises search engine renderers and automated browsers', () => {
    expect(isAutomatedClient(GOOGLEBOT)).toBe(true)
    expect(isAutomatedClient(INSPECTION_TOOL)).toBe(true)
    expect(isAutomatedClient(AUTOMATION)).toBe(true)
  })

  it('does not mistake a phone whose model name contains "bot" for a crawler', () => {
    expect(isAutomatedClient(PERSON)).toBe(false)
  })

  it('treats a missing navigator as a person', () => {
    expect(isAutomatedClient(undefined)).toBe(false)
  })
})

describe('importDuringHydration', () => {
  const failing = () => Promise.reject(new Error('Failed to fetch dynamically imported module: /_nuxt/a.js'))

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('returns the module when it loads', async () => {
    const module = { default: 'body' }
    await expect(importDuringHydration(() => Promise.resolve(module), { isHydrating: true }, GOOGLEBOT)).resolves.toBe(module)
  })

  it('keeps the server markup for a crawler whose renderer missed the code while hydrating', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    await expect(settles(importDuringHydration(failing, { isHydrating: true }, GOOGLEBOT))).resolves.toBe('pending')
    expect(console.warn).toHaveBeenCalledTimes(1)
  })

  it('reads the hydration state when the load starts, not when it fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const nuxtApp = { isHydrating: true }
    const pending = importDuringHydration(() => {
      nuxtApp.isHydrating = false
      return failing()
    }, nuxtApp, GOOGLEBOT)
    await expect(settles(pending)).resolves.toBe('pending')
  })

  it('lets a person see the failure, so the chunk recovery can reload', async () => {
    await expect(importDuringHydration(failing, { isHydrating: true }, PERSON)).rejects.toThrow('dynamically imported module')
  })

  it('lets a crawler see a failure that happens after hydration', async () => {
    await expect(importDuringHydration(failing, { isHydrating: false }, GOOGLEBOT)).rejects.toThrow('dynamically imported module')
  })

  it('turns a loader that throws synchronously into a rejection', async () => {
    const throwing = () => {
      throw new Error('boom')
    }
    await expect(importDuringHydration(throwing, null, PERSON)).rejects.toThrow('boom')
  })
})
