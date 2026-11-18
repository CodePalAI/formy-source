import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, ref, watch } from 'vue'
import { START_LOCATION } from 'vue-router'

type RouteStub = { name: string, path: string, fullPath: string }
type Guard = (to: RouteStub, from: RouteStub | typeof START_LOCATION) => unknown
type AfterHook = (to: RouteStub, from: RouteStub, failure?: unknown) => void

const routeTo = (fullPath: string, name = 'page'): RouteStub => ({
  name,
  path: fullPath.split('?')[0],
  fullPath,
})

let beforeGuard: Guard | null = null
let afterHook: AfterHook | null = null
let currentRoute: RouteStub = routeTo('/')
const assign = vi.fn()

vi.stubGlobal('defineNuxtPlugin', (setup: unknown) => setup)
vi.stubGlobal('watch', watch)
vi.stubGlobal('useRoute', () => currentRoute)
vi.stubGlobal('useRouter', () => ({
  beforeEach: (fn: Guard) => {
    beforeGuard = fn
    return () => {}
  },
  afterEach: (fn: AfterHook) => {
    afterHook = fn
    return () => {}
  },
  resolve: (path: string) => ({ href: path }),
}))

describe('credential route document boundary', () => {
  beforeEach(async () => {
    assign.mockReset()
    beforeGuard = null
    vi.stubGlobal('window', { location: { assign } })
    vi.resetModules()
    const plugin = (await import('../../plugins/00.credential-route-isolation.client.js')).default
    plugin()
  })

  it('leaves the first navigation of a fresh document alone', () => {
    expect(beforeGuard?.(routeTo('/evidence/copies/copy-token'), START_LOCATION)).toBeUndefined()
    expect(assign).not.toHaveBeenCalled()
  })

  it.each([
    ['/home', '/evidence/copies/copy-token'],
    ['/home', '/signing/sign-token'],
    ['/login', '/Signing/sign-token'],
    ['/signing/sign-token', '/home'],
    ['/password/reset/reset-token', '/login'],
  ])('turns %s -> %s into a full document load', (from, to) => {
    expect(beforeGuard?.(routeTo(to), routeTo(from))).toBe(false)
    expect(assign).toHaveBeenCalledWith(to)
  })

  it.each([
    ['/home', '/forms/contact'],
    ['/signing/sign-token', '/signing/sign-token?step=review'],
  ])('keeps %s -> %s client-side', (from, to) => {
    expect(beforeGuard?.(routeTo(to), routeTo(from))).toBeUndefined()
    expect(assign).not.toHaveBeenCalled()
  })
})

describe('meta pixel history tracking', () => {
  const marketing = ref(true)
  const fbqCalls: unknown[][] = []
  let pluginScope: ReturnType<typeof effectScope> | null = null
  let pushStateAtInit: boolean | undefined

  async function runPixel() {
    vi.resetModules()
    const plugin = (await import('../../plugins/meta-pixel-pageview.client.js')).default
    pluginScope = effectScope()
    pluginScope.run(() => plugin())
  }

  beforeEach(() => {
    fbqCalls.splice(0)
    pushStateAtInit = undefined
    marketing.value = true
    afterHook = null
    currentRoute = routeTo('/home', 'home')

    const fbq = Object.assign((...args: unknown[]) => {
      if (args[0] === 'init') pushStateAtInit = fbq.disablePushState
      fbqCalls.push(args)
    }, { disablePushState: undefined as boolean | undefined })

    vi.stubGlobal('useRuntimeConfig', () => ({ public: { metaPixel: { id: '1234567890' } } }))
    vi.stubGlobal('useIsIframe', () => false)
    vi.stubGlobal('useCookieConsent', () => ({ marketingAllowed: marketing }))
    vi.stubGlobal('document', { head: { appendChild: vi.fn() }, createElement: () => ({}) })
    vi.stubGlobal('window', { fbq })
  })

  afterEach(() => {
    pluginScope?.stop()
  })

  it('switches off the pixel\'s own history tracking before init', async () => {
    await runPixel()

    expect(pushStateAtInit).toBe(true)
    expect(window.fbq.disablePushState).toBe(true)
    expect(fbqCalls).toContainEqual(['track', 'PageView'])
  })

  it('keeps history tracking off and sends no PageView on a credential route', async () => {
    await runPixel()
    fbqCalls.splice(0)

    afterHook?.(routeTo('/evidence/copies/copy-token', 'evidence-copies-token'), routeTo('/home', 'home'))

    expect(window.fbq.disablePushState).toBe(true)
    expect(fbqCalls).toContainEqual(['consent', 'revoke'])
    expect(fbqCalls).not.toContainEqual(['track', 'PageView'])
  })

  it('never loads the pixel when the document opens on a credential route', async () => {
    currentRoute = routeTo('/evidence/copies/copy-token', 'evidence-copies-token')
    vi.stubGlobal('window', {})

    await runPixel()

    expect(window.fbq).toBeUndefined()
  })
})
