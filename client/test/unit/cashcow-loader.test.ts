// @vitest-environment jsdom
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/*
 * The storefront loader runs on merchants' shops, so the rules are strict:
 * it ships minified and in sync with its source, stays small, renders nothing
 * it was not asked to, never runs on the checkout, never throws, and every
 * dialog it opens is a real, labelled, keyboard-closable dialog.
 */

const SOURCE = readFileSync(resolve(__dirname, '../../public/widgets/cashcow.js'), 'utf8')
const BUILT = readFileSync(resolve(__dirname, '../../public/widgets/cashcow.min.js'), 'utf8')

type Placement = Record<string, any>

function placement(overrides: Placement = {}): Placement {
  return {
    id: 1,
    mode: 'button',
    paused: false,
    form: { slug: 'quote', title: 'בקשה להצעת מחיר' },
    url: 'https://formy.co.il/forms/quote',
    pages: { scope: 'all', home: false, products: { enabled: false, ids: [] }, categories: { enabled: false }, content: { enabled: false, paths: [] }, thank_you: false },
    appearance: { label: 'הצעת מחיר', color: 'store', side: 'end' },
    trigger: null,
    frequency: null,
    prefill: null,
    ...overrides,
  }
}

function boot(config: Record<string, any> | null, globals: Record<string, unknown> = { store_id: '424242' }) {
  delete (window as any).FormyCashCow
  Object.assign(window, globals)
  const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: () => Promise.resolve(config) })
  ;(window as any).fetch = fetchMock
  ;(window as any).requestIdleCallback = (fn: () => void) => fn()
  // eslint-disable-next-line no-new-func
  new Function(SOURCE)()
  return fetchMock
}

async function settle() {
  for (let i = 0; i < 5; i++) await Promise.resolve()
  await new Promise((done) => setTimeout(done, 0))
}

function hosts(kind?: string) {
  return Array.from(document.querySelectorAll(kind ? `[data-formy-cashcow="${kind}"]` : '[data-formy-cashcow]'))
}

beforeEach(() => {
  document.documentElement.setAttribute('dir', 'rtl')
  document.documentElement.setAttribute('lang', 'he')
  document.body.innerHTML = ''
  window.history.replaceState(null, '', '/')
  window.localStorage.clear()
  window.sessionStorage.clear()
  ;(window as any).matchMedia = (query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })
  ;(window as any).requestAnimationFrame = (fn: () => void) => setTimeout(fn, 0)
})

afterEach(() => {
  for (const key of ['store_id', 'cc_type', 'cc_oid', 'cc_page_info', 'ccpubsub', 'isMobile']) delete (window as any)[key]
  vi.useRealTimers()
})

describe('the shipped file', () => {
  it('is built from the current source', () => {
    const hash = createHash('sha256').update(SOURCE).digest('hex')
    expect(BUILT.split('\n', 1)[0]).toContain(`source sha256:${hash}`)
  })

  it('stays small and plain ASCII', () => {
    expect(gzipSync(BUILT).length).toBeLessThan(8 * 1024)
    expect(/[^\x09\x0a\x0d\x20-\x7e]/.test(BUILT)).toBe(false)
  })
})

describe('deciding where a form shows', () => {
  function api() {
    boot(null)
    return (window as any).FormyCashCow.__test
  }

  it('reads the page from CashCow\'s own globals and addresses', () => {
    const { pageContext } = api()
    ;(window as any).cc_type = 'product'
    ;(window as any).cc_oid = 5101
    window.history.replaceState(null, '', '/p/ceramics-101')

    expect(pageContext()).toMatchObject({ product: true, productId: '5101', home: false, checkout: false, thankYou: false })

    window.history.replaceState(null, '', '/CheckoutCart')
    expect(pageContext().checkout).toBe(true)
  })

  it('treats an order_data block as the thank-you page, whatever the address', () => {
    const { pageContext } = api()
    document.body.innerHTML = '<script id="order_data" type="application/json">{"id":"1122","total_price":"89.9","products":[{"name":"ערכת זיגוג","quantity":"2"}]}</script>'
    window.history.replaceState(null, '', '/my-custom-thanks')

    expect(pageContext()).toMatchObject({ thankYou: true, order: { id: '1122' } })
  })

  it('never shows anything on the checkout', () => {
    const { matches } = api()
    expect(matches(placement(), { checkout: true }, false)).toBe(false)
    expect(matches(placement(), { checkout: true }, true)).toBe(false)
  })

  it('honours page choices, products by id included', () => {
    const { matches } = api()
    const some = placement({ pages: { scope: 'some', home: true, products: { enabled: true, ids: ['5101'] }, categories: { enabled: false }, content: { enabled: true, paths: ['/page/about'] }, thank_you: false } })

    expect(matches(some, { home: true }, false)).toBe(true)
    expect(matches(some, { product: true, productId: '5101' }, false)).toBe(true)
    expect(matches(some, { product: true, productId: '9999' }, false)).toBe(false)
    expect(matches(some, { content: true, path: '/page/about' }, false)).toBe(true)
    expect(matches(some, { content: true, path: '/page/terms' }, false)).toBe(false)
    expect(matches(some, { category: true }, false)).toBe(false)
  })

  it('keeps inline forms off "everywhere" and shows floating ones everywhere in preview', () => {
    const { matches } = api()
    expect(matches(placement({ mode: 'inline' }), { home: true }, false)).toBe(false)
    expect(matches(placement({ pages: { scope: 'some', home: true } }), { category: true }, true)).toBe(true)
  })

  it('carries the finished order into the form when asked to', () => {
    const { formUrl } = api()
    const url = new URL(formUrl(
      placement({ prefill: { order_id: 'f_order', total: 'f_total', products: 'f_products' } }),
      { order: { id: '1122', total_price: '89.9', products: [{ name: 'ערכת זיגוג', quantity: '2' }, { name: 'שובר', quantity: '1' }] } },
    ))

    expect(url.searchParams.get('f_order')).toBe('1122')
    expect(url.searchParams.get('f_total')).toBe('89.9')
    expect(url.searchParams.get('f_products')).toBe('2 × ערכת זיגוג\nשובר')
    expect(url.searchParams.get('utm_source')).toBe('cashcow')
  })

  it('picks readable text for any accent', () => {
    const { readableOn, parseColor } = api()
    expect(readableOn(parseColor('#fadb2d'))).toBe('#15151c')
    expect(readableOn(parseColor('#1e4fd0'))).toBe('#ffffff')
    expect(parseColor('rgb(56, 196, 219)')).toEqual([56, 196, 219])
  })
})

describe('on a store page', () => {
  it('does nothing without a CashCow store id', async () => {
    const fetchMock = boot({ placements: [placement()] }, {})
    await settle()
    expect(fetchMock).not.toHaveBeenCalled()
    expect(hosts()).toHaveLength(0)
  })

  it('asks for this store\'s config without cookies', async () => {
    const fetchMock = boot({ v: 1, placements: [] })
    await settle()
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/api/cashcow/storefront/v1/config?store=424242'),
      expect.objectContaining({ credentials: 'omit' }),
    )
  })

  it('renders a floating button that opens a labelled, closable dialog', async () => {
    boot({ v: 1, placements: [placement()] })
    await settle()

    const [buttonHost] = hosts('button')
    const button = buttonHost.shadowRoot!.querySelector('button')!
    expect(button.textContent).toContain('הצעת מחיר')
    expect(button.getAttribute('aria-haspopup')).toBe('dialog')

    button.click()
    await settle()

    const dialogHost = hosts('dialog')[0]
    const dialog = dialogHost.shadowRoot!.querySelector('[role="dialog"]')!
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    expect(dialog.getAttribute('aria-label')).toBe('בקשה להצעת מחיר')
    expect(dialogHost.shadowRoot!.querySelector('iframe')!.getAttribute('title')).toBe('בקשה להצעת מחיר')
    expect(button.getAttribute('aria-expanded')).toBe('true')

    // A spinner holds the space until the form paints, then gets out of the way.
    const loading = dialogHost.shadowRoot!.querySelector('.loading')!
    expect(loading.getAttribute('role')).toBe('status')
    dialogHost.shadowRoot!.querySelector('iframe')!.dispatchEvent(new Event('load'))
    expect(loading.hasAttribute('data-done')).toBe(true)
    await new Promise((done) => setTimeout(done, 300))
    expect(dialogHost.shadowRoot!.querySelector('.loading')).toBeNull()

    dialogHost.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await new Promise((done) => setTimeout(done, 250))
    expect(hosts('dialog')).toHaveLength(0)
    expect(button.getAttribute('aria-expanded')).toBe('false')
  })

  it('stays out of the checkout entirely', async () => {
    window.history.replaceState(null, '', '/CheckoutCart')
    boot({ v: 1, placements: [placement()] })
    await settle()
    expect(hosts()).toHaveLength(0)
  })

  it('opens a popup once, then respects its frequency and a finished form', async () => {
    vi.useFakeTimers()
    const popup = placement({ id: 7, mode: 'popup', trigger: { kind: 'delay', seconds: 3 }, frequency: { kind: 'days', days: 7 } })
    boot({ v: 1, placements: [popup] })
    await vi.advanceTimersByTimeAsync(10)
    expect(hosts('dialog')).toHaveLength(0)

    await vi.advanceTimersByTimeAsync(3100)
    expect(hosts('dialog')).toHaveLength(1)

    const { popupAllowed } = (window as any).FormyCashCow.__test
    expect(popupAllowed(popup, false)).toBe(false)

    window.localStorage.clear()
    window.localStorage.setItem('formy:cc:done:7', String(Date.now()))
    expect(popupAllowed(popup, false)).toBe(false)
  })

  it('remembers a submission the form reports from its own origin only', async () => {
    boot({ v: 1, placements: [placement({ id: 9 })] })
    await settle()

    window.dispatchEvent(new MessageEvent('message', { origin: 'https://evil.example', data: { type: 'form-submitted', form: { slug: 'quote' } } }))
    expect(window.localStorage.getItem('formy:cc:done:9')).toBeNull()

    window.dispatchEvent(new MessageEvent('message', { origin: 'https://formy.co.il', data: { type: 'form-submitted', form: { slug: 'quote' } } }))
    expect(window.localStorage.getItem('formy:cc:done:9')).not.toBeNull()
  })

  it('puts an inline form where the merchant marked, and nowhere when there is no place', async () => {
    ;(window as any).cc_type = 'product'
    window.history.replaceState(null, '', '/p/ceramics-101')
    const inline = placement({ id: 3, mode: 'inline', pages: { scope: 'some', products: { enabled: true, ids: [] } } })

    boot({ v: 1, placements: [inline] })
    await settle()
    expect(hosts('inline')).toHaveLength(0)

    document.body.innerHTML = '<div class="product"><div data-formy-place></div></div>'
    boot({ v: 1, placements: [inline] })
    await settle()
    expect(document.querySelector('[data-formy-place] [data-formy-cashcow="inline"]')).not.toBeNull()
  })

  it('keeps the store working when Formy does not answer', async () => {
    delete (window as any).FormyCashCow
    ;(window as any).store_id = '424242'
    ;(window as any).fetch = vi.fn().mockRejectedValue(new Error('offline'))
    ;(window as any).requestIdleCallback = (fn: () => void) => fn()
    // eslint-disable-next-line no-new-func
    expect(() => new Function(SOURCE)()).not.toThrow()
    await settle()
    expect(hosts()).toHaveLength(0)
  })

  it('takes the preview token off the address bar and shows the ribbon', async () => {
    window.history.replaceState(null, '', '/?formy_preview=abc.def&x=1')
    const fetchMock = boot({ v: 1, preview: true, placements: [placement({ paused: true })] })
    await settle()

    expect(fetchMock.mock.calls[0][0]).toContain('&preview=abc.def')
    expect(window.location.search).toBe('?x=1')
    expect(hosts('ribbon')).toHaveLength(1)
  })
})
