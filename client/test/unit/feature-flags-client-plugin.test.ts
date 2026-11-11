import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { ref } from 'vue'
import { useFeatureFlag } from '../../composables/useFeatureFlag'

/**
 * Regression cover for the "upgrade prompt never renders on the dashboard" bug.
 *
 * `/home`, `/admin` and the form editor routes are declared `ssr: false` in
 * `nuxt.config.ts`. Nuxt does not run server plugins for those routes, so
 * `plugins/feature-flags.server.js` never populates `useState('featureFlags')`
 * and the hydrated payload carries no flags at all. The client plugin used to
 * only *provide* a refresh helper, which meant every `billing.enabled` gate on
 * the dashboard read `undefined` and silently hid itself.
 *
 * Two behaviours are pinned here:
 *   1. The client plugin fetches flags when the payload left the state empty
 *      (and skips the request when SSR already hydrated them).
 *   2. It talks to `/content/feature-flags` via the API client, not the Nitro
 *      route at `/api/feature-flags` — the edge routes `/api/*` to Laravel, so
 *      that path 404s in the browser and the refresh helper can never recover.
 */

const listMock = vi.fn()

vi.mock('~/api/content', () => ({
  contentApi: {
    featureFlags: {
      list: (...args: unknown[]) => listMock(...args),
    },
  },
}))

const states = new Map<string, ReturnType<typeof ref>>()

;(globalThis as any).useState = (key: string, factory: () => unknown) => {
  if (!states.has(key)) {
    states.set(key, ref(typeof factory === 'function' ? factory() : factory))
  }
  return states.get(key)
}
;(globalThis as any).defineNuxtPlugin = (plugin: unknown) => plugin

const pluginModule = await import('../../plugins/feature-flags.client.js')
const plugin = pluginModule.default as {
  name: string
  enforce?: string
  setup: (nuxtApp: { provide: (key: string, value: unknown) => void }) => Promise<void>
}

function makeNuxtApp() {
  const provided: Record<string, any> = {}
  return {
    provided,
    provide: (key: string, value: unknown) => {
      provided[key] = value
    },
  }
}

describe('feature-flags client plugin', () => {
  beforeEach(() => {
    states.clear()
    listMock.mockReset()
  })

  it('fetches flags when the SSR payload left the state empty (SPA routes)', async () => {
    listMock.mockResolvedValue({ billing: { enabled: true } })

    const nuxtApp = makeNuxtApp()
    await plugin.setup(nuxtApp)

    expect(listMock).toHaveBeenCalledTimes(1)
    expect(states.get('featureFlags')!.value).toEqual({ billing: { enabled: true } })
  })

  it('does not refetch when SSR already hydrated the flags', async () => {
    ;(globalThis as any).useState('featureFlags', () => ({})).value = {
      billing: { enabled: true },
    }

    await plugin.setup(makeNuxtApp())

    expect(listMock).not.toHaveBeenCalled()
  })

  it('reads and refreshes SMS availability from the controller root payload', async () => {
    expect(useFeatureFlag('integrations_configured.sms', false)).toBe(false)
    listMock.mockResolvedValue({ integrations_configured: { sms: false } })
    const nuxtApp = makeNuxtApp()
    await plugin.setup(nuxtApp)
    expect(useFeatureFlag('integrations_configured.sms', true)).toBe(false)

    listMock.mockResolvedValue({ integrations_configured: { sms: true } })
    await nuxtApp.provided.refreshFeatureFlags()
    expect(useFeatureFlag('integrations_configured.sms', false)).toBe(true)
  })

  it('never blocks app start when the flags request fails', async () => {
    listMock.mockRejectedValue(new Error('network down'))
    const consoleWarn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    await expect(plugin.setup(makeNuxtApp())).resolves.toBeUndefined()
    expect(states.get('featureFlags')!.value).toEqual({})

    consoleWarn.mockRestore()
  })

  it('exposes a cache-busting refresh helper that updates the shared state', async () => {
    listMock.mockResolvedValue({ billing: { enabled: false } })
    const nuxtApp = makeNuxtApp()
    await plugin.setup(nuxtApp)

    listMock.mockResolvedValue({ billing: { enabled: true } })
    const flags = await nuxtApp.provided.refreshFeatureFlags()

    expect(flags).toEqual({ billing: { enabled: true } })
    expect(states.get('featureFlags')!.value).toEqual({ billing: { enabled: true } })

    const [options] = listMock.mock.calls.at(-1)!
    expect(typeof (options as any).query.t).toBe('number')
  })

  it('is not hoisted above module plugins (the API client needs the Pinia store)', () => {
    expect(plugin.enforce).toBeUndefined()
  })

  it('uses the browser-reachable content endpoint, not the Nitro /api route', () => {
    const source = readFileSync(
      resolve(__dirname, '../../plugins/feature-flags.client.js'),
      'utf8',
    )
    expect(source).not.toMatch(/\$fetch\(\s*['"]\/api\/feature-flags/)
    expect(source).toContain('contentApi.featureFlags.list')
  })
})

describe('UpgradeBanner dismissal cookie', () => {
  it('expires after seven days, not seven thousand', () => {
    const source = readFileSync(
      resolve(__dirname, '../../components/dashboard/UpgradeBanner.vue'),
      'utf8',
    )
    const match = source.match(/maxAge:\s*(.+?),/)

    expect(match).not.toBeNull()
    // Nuxt's `useCookie` maxAge is expressed in seconds. Multiplying by 1000
    // pinned the dismissal for ~19 years, so a single dismissal permanently
    // removed the upgrade banner.
    // eslint-disable-next-line no-eval
    expect(eval(match![1].replace('COOKIE_EXPIRY_DAYS', '7'))).toBe(604800)
  })
})
