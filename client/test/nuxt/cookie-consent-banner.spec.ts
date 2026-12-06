// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { flushPromises, mount } from '@vue/test-utils'
import { computed, reactive, ref } from 'vue'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { COOKIE_PREFERENCES_EVENT } from '../../lib/privacy/cookie-consent.js'

const {
  closePreferences,
  save,
} = vi.hoisted(() => ({
  closePreferences: vi.fn(),
  save: vi.fn(),
}))
const preferences = ref(null as null | { analytics: boolean; marketing: boolean })
const preferencesOpen = ref(false)
const route = reactive({ path: '/' })

mockNuxtImport('useIsIframe', () => () => false)
mockNuxtImport('useRoute', () => () => route)
mockNuxtImport('useCookieConsent', () => () => ({
  preferences,
  preferencesOpen,
  hasDecision: computed(() => preferences.value !== null),
  save,
  closePreferences,
}))

// @ts-expect-error Vue SFC imports are transformed by the Nuxt Vitest project.
import CookieConsentBanner from '../../components/global/CookieConsentBanner.vue'

function mountBanner() {
  return mount(CookieConsentBanner, {
    global: {
      stubs: {
        NuxtLink: { template: '<a><slot /></a>' },
        UIcon: { template: '<span />' },
        Transition: false,
      },
    },
  })
}

beforeEach(() => {
  preferences.value = null
  preferencesOpen.value = false
  route.path = '/'
  closePreferences.mockReset()
  save.mockReset()
})

describe('CookieConsentBanner', () => {
  it('offers accept, reject, and customize without hiding the reject choice', async () => {
    const wrapper = mountBanner()

    expect(wrapper.text()).toContain('אישור הכול')
    expect(wrapper.text()).toContain('הכרחיות בלבד')
    expect(wrapper.text()).toContain('התאמה אישית')

    await wrapper.get('button:nth-of-type(2)').trigger('click')
    expect(save).toHaveBeenCalledWith({ analytics: false, marketing: false })
    expect(wrapper.find('[aria-labelledby="cookie-consent-title"]').exists()).toBe(false)
  })

  it('saves separate analytics and marketing preferences', async () => {
    const wrapper = mountBanner()
    const customizeButton = wrapper.findAll('button').find((button) => button.text().includes('התאמה אישית'))
    await customizeButton!.trigger('click')

    expect(wrapper.text()).toContain('Google Ads ו-Meta')
    const toggles = wrapper.findAll('input[type="checkbox"]')
    expect(toggles).toHaveLength(2)
    await toggles[0].setValue(true)
    await toggles[1].setValue(false)
    const saveButton = wrapper.findAll('button').find((button) => button.text().includes('שמירת הבחירה'))
    await saveButton!.trigger('click')

    expect(save).toHaveBeenCalledWith({ analytics: true, marketing: false })
    expect(wrapper.find('[aria-labelledby="cookie-consent-title"]').exists()).toBe(false)
  })

  it('reopens detailed settings from an external footer or policy action', async () => {
    preferences.value = { analytics: true, marketing: false }
    const wrapper = mountBanner()

    expect(wrapper.find('[aria-labelledby="cookie-consent-title"]').exists()).toBe(false)
    window.dispatchEvent(new CustomEvent(COOKIE_PREFERENCES_EVENT))
    await wrapper.vm.$nextTick()

    expect(wrapper.text()).toContain('הגדרות פרטיות')
    expect(wrapper.findAll('input[type="checkbox"]')).toHaveLength(2)
  })
})

/**
 * The customize view is fixed to the screen's bottom edge. With large text or a
 * short screen it grew taller than the screen and its upper part went past the
 * top, out of reach: it is held within the screen and scrolls in itself. The
 * first-visit sheet is not held, and what the view saves is as before.
 */
describe('CookieConsentBanner customize view within the screen', () => {
  const dialog = (wrapper: ReturnType<typeof mountBanner>) => wrapper.get('[role="dialog"]')

  it('is held within the screen when customizing, from "התאמה אישית", and the first-visit sheet is not', async () => {
    const wrapper = mountBanner()
    expect(dialog(wrapper).attributes('data-customizing')).toBeUndefined()

    await wrapper.findAll('button').find(button => button.text() === 'התאמה אישית')!.trigger('click')
    expect(dialog(wrapper).attributes('data-customizing')).toBe('')
    // The same native controls, in the same order: two checkboxes, then the two choices
    expect(wrapper.findAll('input[type="checkbox"]')).toHaveLength(2)
    expect(wrapper.findAll('button').map(button => button.text())).toEqual(['הכרחיות בלבד', 'שמירת הבחירה'])

    const toggles = wrapper.findAll('input[type="checkbox"]')
    await toggles[0].setValue(true)
    await wrapper.findAll('button').find(button => button.text() === 'שמירת הבחירה')!.trigger('click')
    expect(save).toHaveBeenCalledWith({ analytics: true, marketing: false })
    expect(wrapper.find('[role="dialog"]').exists()).toBe(false)
  })

  it('is held within the screen when reopened from the footer or the policy', async () => {
    preferences.value = { analytics: false, marketing: true }
    const wrapper = mountBanner()
    window.dispatchEvent(new CustomEvent(COOKIE_PREFERENCES_EVENT))
    await wrapper.vm.$nextTick()

    expect(dialog(wrapper).attributes('data-customizing')).toBe('')
    expect(wrapper.get('[aria-label="סגירת הגדרות פרטיות"]').element.tagName).toBe('BUTTON')
  })

  it('holds it within the screen, below the top safe area, scrolling in itself', () => {
    const source = readFileSync(resolve(__dirname, '../../components/global/CookieConsentBanner.vue'), 'utf8')
    const style = source.slice(source.indexOf('<style scoped>'))
    const rule = style.match(/section\[data-customizing\]\s*\{([^}]*)\}/)?.[1] ?? ''

    expect(rule).toContain('max-height: calc(100dvh - env(safe-area-inset-top, 0px));')
    expect(rule).toContain('max-height: calc(100vh - env(safe-area-inset-top, 0px));')
    expect(rule).toContain('overflow-y: auto;')
    expect(rule).toContain('overscroll-behavior: contain;')
  })
})

/**
 * With little room (large text, a short screen) the sheet as usually laid out
 * would fill more than about 40% of the screen: it is compact then, the title,
 * "פרטים" and the three choices, the explanation behind "פרטים". The choices
 * and what they save are exactly as before.
 */
describe('CookieConsentBanner with little room', () => {
  const sheet = { usual: 0, compact: 0 }
  const innerHeight = window.innerHeight

  // The sheet's height as laid out: usually, and compact (`data-compact` on the sheet)
  function layOut(usual: number, compact: number) {
    Object.assign(sheet, { usual, compact })
  }

  async function settle() {
    for (let step = 0; step < 4; step += 1) {
      await flushPromises()
      await new Promise(resolve => setTimeout(resolve, 0))
    }
  }

  async function resizeTo(height: number) {
    Object.defineProperty(window, 'innerHeight', { value: height, configurable: true, writable: true })
    window.dispatchEvent(new Event('resize'))
    await settle()
  }

  beforeEach(() => {
    layOut(0, 0)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const height = this.getAttribute('role') === 'dialog' ? (this.hasAttribute('data-compact') ? sheet.compact : sheet.usual) : 0
      return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom: height, width: 0, height, toJSON: () => ({}) } as DOMRect
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    Object.defineProperty(window, 'innerHeight', { value: innerHeight, configurable: true, writable: true })
  })

  const toggle = (wrapper: ReturnType<typeof mountBanner>) => wrapper.find('[data-testid="cookie-consent-details-toggle"]')
  const choices = (wrapper: ReturnType<typeof mountBanner>) => wrapper.findAll('button').filter(button => button.attributes('data-testid') !== 'cookie-consent-details-toggle').map(button => button.text())

  it('keeps the usual sheet where it fits: no "פרטים", nothing compact', async () => {
    layOut(200, 150)
    const wrapper = mountBanner()
    await settle()

    expect(wrapper.find('[role="dialog"]').attributes('data-compact')).toBeUndefined()
    expect(toggle(wrapper).exists()).toBe(false)
    expect(choices(wrapper)).toEqual(['אישור הכול', 'הכרחיות בלבד', 'התאמה אישית'])
    const description = wrapper.get('#cookie-consent-description')
    expect(description.classes()).toEqual(['consent-description', 'inline'])
    expect(description.attributes('tabindex')).toBeUndefined()
    expect(description.attributes('style')).toBeUndefined()
  })

  it('is always the compact bar on a phone, even where the usual sheet fits', async () => {
    const innerWidth = window.innerWidth
    Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true, writable: true })
    try {
      layOut(170, 120)
      const wrapper = mountBanner()
      await settle()

      expect(wrapper.get('[role="dialog"]').attributes('data-compact')).toBe('')
      expect(toggle(wrapper).exists()).toBe(true)
      expect(choices(wrapper)).toEqual(['אישור הכול', 'הכרחיות בלבד', 'התאמה אישית'])
    }
    finally {
      Object.defineProperty(window, 'innerWidth', { value: innerWidth, configurable: true, writable: true })
    }
  })

  it('is compact when the usual sheet would fill more than 40% of the screen: the title, "פרטים" and the three choices', async () => {
    // 768px tall: 40% is 307px
    layOut(481, 250)
    const wrapper = mountBanner()
    await settle()

    const dialog = wrapper.get('[role="dialog"]')
    expect(dialog.attributes('data-compact')).toBe('')
    expect(dialog.attributes('aria-labelledby')).toBe('cookie-consent-title')
    expect(dialog.attributes('aria-describedby')).toBe('cookie-consent-description')
    expect(wrapper.get('#cookie-consent-title').text()).toBe('הבחירה שלכם לגבי מדידה ופרסום')

    const details = toggle(wrapper)
    expect(details.element.tagName).toBe('BUTTON')
    expect(details.attributes('type')).toBe('button')
    expect(details.text()).toBe('פרטים')
    expect(details.attributes('aria-expanded')).toBe('false')
    expect(details.attributes('aria-controls')).toBe('cookie-consent-description')
    // The explanation stays in the page (it is the sheet's description), behind "פרטים"
    expect(wrapper.get('#cookie-consent-description').classes()).not.toContain('is-open')
    expect(wrapper.get('#cookie-consent-description').text()).toContain('עוגיות הכרחיות מפעילות את Formy.')
    expect(choices(wrapper)).toEqual(['אישור הכול', 'הכרחיות בלבד', 'התאמה אישית'])
  })

  it('opens and closes the explanation without saving anything, within what is left of the 40%', async () => {
    layOut(481, 250)
    const wrapper = mountBanner()
    await settle()
    const description = wrapper.get('#cookie-consent-description')
    Object.defineProperty(description.element, 'scrollHeight', { value: 300, configurable: true })

    await toggle(wrapper).trigger('click')
    await settle()
    expect(toggle(wrapper).attributes('aria-expanded')).toBe('true')
    expect(description.classes()).toContain('is-open')
    // 307px for the sheet, 250px of it the title and the choices: 57px for the explanation, which scrolls in itself
    expect(description.attributes('style')).toContain('--consent-details-max: 57px')
    expect(description.attributes('tabindex')).toBe('0')

    await toggle(wrapper).trigger('click')
    await settle()
    expect(toggle(wrapper).attributes('aria-expanded')).toBe('false')
    expect(description.classes()).not.toContain('is-open')
    expect(description.attributes('tabindex')).toBeUndefined()
    expect(save).not.toHaveBeenCalled()
  })

  it('marks focus on the scrolling explanation with the house focus token, which forced colors make Highlight', () => {
    const source = readFileSync(resolve(__dirname, '../../components/global/CookieConsentBanner.vue'), 'utf8')
    const style = source.slice(source.indexOf('<style'))
    expect(style).toMatch(/\.consent-description\.is-open:focus-visible \{\s*outline: 2px solid var\(--color-focus-ring\);/)
    expect(style).not.toMatch(/outline(-color)?:[^;]*--color-brand-/)
  })

  it('saves each choice exactly as the usual sheet does', async () => {
    layOut(481, 250)
    const wrapper = mountBanner()
    await settle()
    await wrapper.findAll('button').find(button => button.text() === 'הכרחיות בלבד')!.trigger('click')
    expect(save).toHaveBeenCalledWith({ analytics: false, marketing: false })

    preferences.value = null
    save.mockReset()
    const again = mountBanner()
    await settle()
    expect(toggle(again).exists()).toBe(true)
    await again.findAll('button').find(button => button.text() === 'אישור הכול')!.trigger('click')
    expect(save).toHaveBeenCalledWith({ analytics: true, marketing: true })
  })

  it('decides on the sheet as usually laid out, so it never flips back by being compact, and leaves it when there is room', async () => {
    layOut(481, 250)
    const wrapper = mountBanner()
    await settle()
    expect(toggle(wrapper).exists()).toBe(true)

    // Measured again (a resize): the compact sheet's own 250px are never what decides
    await resizeTo(760)
    expect(wrapper.get('[role="dialog"]').attributes('data-compact')).toBe('')
    expect(toggle(wrapper).exists()).toBe(true)

    // A taller screen: 40% of 1400px is 560px, the usual 481px fit
    await resizeTo(1400)
    expect(wrapper.get('[role="dialog"]').attributes('data-compact')).toBeUndefined()
    expect(toggle(wrapper).exists()).toBe(false)
    expect(wrapper.get('#cookie-consent-description').classes()).toEqual(['consent-description', 'inline'])
  })
})

/**
 * The sheet is fixed over the bottom of the screen. At 390px it covered the
 * footer's last links on 242 pages even with the page scrolled to its end, and
 * a link that took focus could sit under it. While it shows, the page ends
 * that much further down and scrolls a focused control to above it.
 */
describe('CookieConsentBanner and the end of the page', () => {
  // The sheet's border box, top border included, at a fraction of a pixel
  const SHEET = 240.4
  const root = document.documentElement

  class SheetResizeObserver {
    constructor(private readonly callback: ResizeObserverCallback) {}
    observe(target: Element) {
      queueMicrotask(() => this.callback([{
        target,
        contentRect: { width: 390, height: SHEET - 1 },
        borderBoxSize: [{ inlineSize: 390, blockSize: SHEET }],
        contentBoxSize: [{ inlineSize: 390, blockSize: SHEET - 1 }],
        devicePixelContentBoxSize: [],
      } as unknown as ResizeObserverEntry], this as unknown as ResizeObserver))
    }
    unobserve() {}
    disconnect() {}
  }

  async function settle() {
    for (let step = 0; step < 4; step += 1) {
      await flushPromises()
      await new Promise(resolve => setTimeout(resolve, 0))
    }
  }

  const clearance = () => ({
    marked: root.hasAttribute('data-cookie-sheet'),
    height: root.style.getPropertyValue('--cookie-sheet-height'),
  })

  const clear = () => {
    root.removeAttribute('data-cookie-sheet')
    root.style.removeProperty('--cookie-sheet-height')
  }

  beforeEach(() => {
    clear()
    vi.stubGlobal('ResizeObserver', SheetResizeObserver)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    clear()
  })

  it('makes room for the whole sheet while it shows, and takes it back with the choice', async () => {
    const wrapper = mountBanner()
    await settle()
    expect(clearance()).toEqual({ marked: true, height: '241px' })

    const necessaryOnly = wrapper.findAll('button').find(button => button.text().includes('הכרחיות בלבד'))
    await necessaryOnly!.trigger('click')
    await settle()
    expect(clearance()).toEqual({ marked: false, height: '' })
  })

  it('takes the room back when the sheet leaves the page', async () => {
    const wrapper = mountBanner()
    await settle()
    expect(clearance().marked).toBe(true)

    wrapper.unmount()
    expect(clearance()).toEqual({ marked: false, height: '' })
  })

  it('leaves the page alone once a choice was made', async () => {
    preferences.value = { analytics: false, marketing: false }
    mountBanner()
    await settle()
    expect(clearance()).toEqual({ marked: false, height: '' })
  })

  it('leaves a public form\'s page alone: the sheet shows, the page gets no extra room', async () => {
    route.path = '/forms/sample-form'
    const wrapper = mountBanner()
    await settle()
    expect(wrapper.find('[aria-labelledby="cookie-consent-title"]').exists()).toBe(true)
    expect(clearance()).toEqual({ marked: false, height: '' })
  })

  it('takes the room back on the way into a public form, and makes it again on the way out', async () => {
    mountBanner()
    await settle()
    expect(clearance()).toEqual({ marked: true, height: '241px' })

    route.path = '/forms/sample-form'
    await settle()
    expect(clearance()).toEqual({ marked: false, height: '' })

    route.path = '/pricing'
    await settle()
    expect(clearance()).toEqual({ marked: true, height: '241px' })
  })

  it('pads only the end of the page, in the base layer, so a page\'s own scroll padding still wins', () => {
    const css = readFileSync(resolve(__dirname, '../../css/app.css'), 'utf8')
    const start = css.indexOf('@layer base')
    let depth = 0
    let end = css.indexOf('{', start)
    for (let index = end; index < css.length; index += 1) {
      if (css[index] === '{') depth += 1
      if (css[index] === '}' && --depth === 0) { end = index; break }
    }
    const base = css.slice(start, end)
    const rule = base.match(/html\[data-cookie-sheet\]\s*\{([^}]*)\}/)
    expect(rule, 'html[data-cookie-sheet] belongs in @layer base').not.toBeNull()
    const body = rule![1]
    expect(body).toMatch(/padding-block-end:\s*var\(--cookie-sheet-height, 0px\);/)
    expect(body).toMatch(/scroll-padding-block-end:\s*calc\(var\(--cookie-sheet-height, 0px\) \+ 0\.5rem\);/)
    // Longhands only: a shorthand would reset the page's other sides.
    expect(body).not.toMatch(/(^|[\s;])(scroll-)?padding\s*:/)
    expect(css.match(/html\[data-cookie-sheet\]/g)).toHaveLength(1)
  })
})
