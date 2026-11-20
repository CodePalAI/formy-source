// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { startHostHeightSync } from '~/lib/cashcow/host-height.js'
import { isCashCowEmbeddedPage, isCashCowPage } from '~/lib/cashcow/routes.js'
import { isCredentialPath } from '~/lib/privacy/credential-routes.js'
import { scrubCredentialUrlString } from '~/lib/privacy/scrub-credential-urls.js'
import { isPostAuthLandingUrl, resolvePostAuthDestination } from '~/lib/auth/post-auth-destination'
import { cashcowErrorCode, takeSignedRequest } from '~/composables/cashcow/useCashCowApp'
import { blankDraft, describePages, draftFrom, placementError } from '~/composables/cashcow/useCashCowPlacements'
import { cashcowFrameAncestors, CASHCOW_APP_ROUTE_RE, CASHCOW_CONNECT_ROUTE_RE } from '~/lib/cashcow/framing.js'

describe('telling CashCow\'s host how tall the page is', () => {
  function frameWindow(parent: { postMessage: ReturnType<typeof vi.fn> }) {
    let observed: (() => void) | null = null
    const frames: Array<() => void> = []
    const win = {
      parent,
      getComputedStyle: () => ({ marginTop: '0px', marginBottom: '0px' }),
      requestAnimationFrame: (fn: () => void) => frames.push(fn),
      cancelAnimationFrame: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      ResizeObserver: class {
        constructor(cb: () => void) { observed = cb }
        observe() {}
        disconnect() {}
      },
    }
    const flush = () => { while (frames.length) frames.shift()!() }
    return { win, resize: () => { observed?.(); flush() }, flush }
  }

  it('speaks appmarket_settings.js\'s message, and only when the height changes', () => {
    const parent = { postMessage: vi.fn() }
    const { win, resize, flush } = frameWindow(parent)
    let height = 640
    const element = { getBoundingClientRect: () => ({ height }) }

    const stop = startHostHeightSync(element as any, { win: win as any, target: parent as any })
    flush()
    expect(parent.postMessage).toHaveBeenLastCalledWith({ type: 'height', height: 640 }, '*')

    resize()
    expect(parent.postMessage).toHaveBeenCalledTimes(1)

    height = 1180.4
    resize()
    expect(parent.postMessage).toHaveBeenLastCalledWith({ type: 'height', height: 1181 }, '*')
    stop()
  })

  it('stays silent outside a frame', () => {
    const element = { getBoundingClientRect: () => ({ height: 100 }) }
    const win = { parent: null as unknown }
    win.parent = win
    const stop = startHostHeightSync(element as any, { win: win as any })
    expect(typeof stop).toBe('function')
  })
})

describe('the CashCow pages', () => {
  it('are recognised for opting out of the app shell', () => {
    expect(isCashCowPage('/cashcow/app')).toBe(true)
    expect(isCashCowPage('/cashcow/connect?state=x')).toBe(true)
    expect(isCashCowPage('/cashcowboy')).toBe(false)
    expect(isCashCowEmbeddedPage('/cashcow/app?signed_request=x')).toBe(true)
    expect(isCashCowEmbeddedPage('/cashcow/connect')).toBe(false)
  })

  it('are credential pages for every tracker, and their secrets never reach a report', () => {
    expect(isCredentialPath('/cashcow/app?signed_request=abc')).toBe(true)
    expect(isCredentialPath('/cashcow/connect?state=abc')).toBe(true)
    expect(scrubCredentialUrlString('https://formy.co.il/cashcow/app?signed_request=live-secret0&x=1'))
      .not.toContain('live-secret0')
    expect(scrubCredentialUrlString('https://formy.co.il/cashcow/connect?state=live-state'))
      .not.toContain('live-state')
    expect(scrubCredentialUrlString('/api/cashcow/link-requests/live-state'))
      .toBe('/api/cashcow/link-requests/[redacted]')
  })

  it('may be framed by CashCow only: the settings page, never the approval popup', () => {
    expect(CASHCOW_APP_ROUTE_RE.test('/cashcow/app?signed_request=x')).toBe(true)
    expect(CASHCOW_APP_ROUTE_RE.test('/cashcow/apps')).toBe(false)
    expect(CASHCOW_CONNECT_ROUTE_RE.test('/cashcow/connect?state=x')).toBe(true)

    const production = cashcowFrameAncestors('https://app.cashcow.co.il https://*.cashcow.co.il, javascript:alert(1) http://insecure.example', 'production')
    expect(production).toBe("'self' https://app.cashcow.co.il https://*.cashcow.co.il")
    expect(cashcowFrameAncestors('', 'local')).toContain('http://localhost:3000')
  })

  it('brings a new or returning account back to the connect popup after signing in', () => {
    const intended = '/cashcow/connect?state=abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUV'
    expect(isPostAuthLandingUrl(intended)).toBe(true)
    expect(resolvePostAuthDestination({ intendedUrl: intended })).toBe(intended)
    expect(resolvePostAuthDestination({ intendedUrl: intended, isNewUser: true })).toBe(intended)
  })
})

describe('the settings page session', () => {
  it('takes the signed_request off the address bar and returns it once', () => {
    window.history.replaceState(null, '', '/cashcow/app?signed_request=abc123&x=1#top')

    expect(takeSignedRequest(window)).toBe('abc123')
    expect(window.location.search).toBe('?x=1')
    expect(window.location.hash).toBe('#top')
    expect(takeSignedRequest(window)).toBeNull()
  })

  it('reads the API\'s refusal codes', () => {
    expect(cashcowErrorCode({ data: { code: 'cashcow.launch_invalid' } })).toBe('launch_invalid')
    expect(cashcowErrorCode({ status: 401 })).toBe('session_expired')
    expect(cashcowErrorCode({ statusCode: 429 })).toBe('busy')
    expect(cashcowErrorCode(new Error('offline'))).toBe('network')
  })
})

describe('placements as the merchant reads them', () => {
  it('describes where a form shows in one short line', () => {
    expect(describePages({ scope: 'all' })).toBe('בכל האתר')
    expect(describePages({
      scope: 'some',
      home: true,
      products: { enabled: true, ids: ['1', '2', '3'] },
      categories: { enabled: false },
      content: { enabled: true, paths: ['/page/about'] },
      thank_you: true,
    })).toBe('דף הבית, 3 מוצרים, דף תוכן אחד, עמוד התודה')
  })

  it('opens a saved placement for editing without losing defaults', () => {
    const draft = draftFrom({ id: 4, form: { id: 9 }, mode: 'popup', status: 'paused', pages: { scope: 'some', home: true }, appearance: { label: 'דברו איתנו' } })

    expect(draft).toMatchObject({ id: 4, form_id: 9, mode: 'popup', status: 'paused' })
    expect(draft.pages.products).toEqual({ enabled: false, ids: [] })
    expect(draft.appearance).toEqual({ label: 'דברו איתנו', color: 'store', side: 'end' })
    expect(blankDraft().pages.scope).toBe('all')
  })

  it('shows only server messages written for a reader', () => {
    expect(placementError({ data: { errors: { pages: ['בחרו לפחות סוג עמוד אחד.'] } } })).toBe('בחרו לפחות סוג עמוד אחד.')
    expect(placementError({ data: { message: 'Server Error' } })).toContain('השמירה לא הצליחה')
  })
})

describe('the headers the CashCow pages are served with', () => {
  async function render(url: string, env = 'production') {
    vi.stubGlobal('defineNitroPlugin', (plugin: unknown) => plugin)
    vi.stubGlobal('useRuntimeConfig', () => ({
      allowedEmbedDomains: 'trusted.example',
      cashcowFrameAncestors: 'https://app.cashcow.co.il https://*.cashcow.co.il',
      public: { env },
    }))
    let callback: (response: any, context: any) => void = () => {}
    const { default: plugin } = await import('../../server/plugins/embeddable.js')
    plugin({ hooks: { hook: (_name: string, fn: typeof callback) => { callback = fn } } })
    const response = { headers: { 'X-Frame-Options': 'SAMEORIGIN', 'content-security-policy': "frame-ancestors 'self'" } as Record<string, string> }
    callback(response, { event: { node: { req: { url, headers: { referer: 'https://trusted.example' } } } } })
    return response.headers
  }

  it('lets CashCow, and only CashCow, frame the settings page', async () => {
    const headers = await render('/cashcow/app?signed_request=x')
    expect(headers['Content-Security-Policy']).toBe("frame-ancestors 'self' https://app.cashcow.co.il https://*.cashcow.co.il;")
    expect(headers['X-Frame-Options']).toBeUndefined()
    expect(headers['Referrer-Policy']).toBe('no-referrer')
    expect(headers['Cache-Control']).toBe('no-store')
  })

  it('never lets anyone frame the approval popup', async () => {
    const headers = await render('/cashcow/connect?state=x')
    expect(headers['Content-Security-Policy']).toBe("frame-ancestors 'none'")
    expect(headers['X-Frame-Options']).toBe('DENY')
  })
})
