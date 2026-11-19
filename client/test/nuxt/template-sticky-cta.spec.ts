// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount, type VueWrapper } from '@vue/test-utils'
import { nextTick, ref } from 'vue'
import TemplateStickyCta from '../../components/pages/templates/TemplateStickyCta.vue'

const observed = new Map<Element, (entries: Array<Partial<IntersectionObserverEntry>>) => void>()
const phone = { matches: true }

vi.mock('@vueuse/core', async (original) => ({
  ...await original<typeof import('@vueuse/core')>(),
  // happy-dom lays nothing out; the bar measures as a real phone bar would.
  useElementSize: () => ({ width: ref(390), height: ref(76) }),
}))

let wrapper: VueWrapper | null = null
let hero: HTMLElement
let end: HTMLElement

function emit(target: Element, entry: Partial<IntersectionObserverEntry>) {
  observed.get(target)?.([{ target, ...entry }])
}

async function mountBar() {
  wrapper = mount(TemplateStickyCta, {
    attachTo: document.body,
    props: { to: { name: 'register', query: { template: 't', ref: 'templates_detail' } }, label: 'שימוש בתבנית', heroTarget: hero, endTarget: end },
    global: {
      stubs: {
        UButton: { props: ['to', 'label'], template: '<a :data-to="JSON.stringify(to)">{{ label }}</a>' },
        TrackClick: { template: '<span><slot /></span>' },
      },
    },
  })
  await nextTick()
  return wrapper
}

const bar = () => wrapper!.get('[data-testid="template-sticky-cta"]')
const shown = () => (bar().element as HTMLElement).style.display !== 'none'

async function scrollPastHero() {
  emit(hero, { isIntersecting: false, boundingClientRect: { bottom: -40 } as DOMRectReadOnly })
  await nextTick()
}

beforeEach(() => {
  observed.clear()
  phone.matches = true
  useState('cookie-consent-height').value = 0
  useState('template-sticky-cta-height').value = 0
  document.documentElement.style.scrollPaddingBottom = ''
  hero = document.createElement('div')
  end = document.createElement('div')
  document.body.append(hero, end)
  vi.stubGlobal('IntersectionObserver', class {
    constructor(private callback: (entries: Array<Partial<IntersectionObserverEntry>>) => void) {}
    observe(target: Element) { observed.set(target, this.callback) }
    unobserve() {}
    disconnect() {}
  })
  vi.stubGlobal('matchMedia', (media: string) => ({
    get matches() { return phone.matches }, media, onchange: null,
    addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
  }))
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  hero.remove()
  end.remove()
  vi.unstubAllGlobals()
})

describe('template sticky CTA', () => {
  it('waits until the hero action has scrolled above the screen', async () => {
    await mountBar()
    expect(shown()).toBe(false)
    emit(hero, { isIntersecting: false, boundingClientRect: { bottom: 900 } as DOMRectReadOnly })
    await nextTick()
    expect(shown()).toBe(false)
    await scrollPastHero()
    expect(shown()).toBe(true)
    expect(JSON.parse(bar().get('a').attributes('data-to')).query.ref).toBe('templates_detail')
  })

  it('keeps focus targets and the support launcher clear of the bar, then releases them', async () => {
    document.documentElement.style.scrollPaddingBottom = '12px'
    await mountBar()
    await scrollPastHero()
    expect(document.documentElement.style.scrollPaddingBottom).toBe('84px')
    expect(useState('template-sticky-cta-height').value).toBe(76)
    emit(hero, { isIntersecting: true, boundingClientRect: { bottom: 300 } as DOMRectReadOnly })
    await nextTick()
    expect(shown()).toBe(false)
    expect(document.documentElement.style.scrollPaddingBottom).toBe('12px')
    expect(useState('template-sticky-cta-height').value).toBe(0)
  })

  it('steps aside for the action under the preview', async () => {
    await mountBar()
    await scrollPastHero()
    emit(end, { isIntersecting: true })
    await nextTick()
    expect(shown()).toBe(false)
    emit(end, { isIntersecting: false })
    await nextTick()
    expect(shown()).toBe(true)
  })

  it('stays out of the way of the cookie choice', async () => {
    useState('cookie-consent-height').value = 320
    await mountBar()
    await scrollPastHero()
    expect(shown()).toBe(false)
    useState('cookie-consent-height').value = 0
    await nextTick()
    expect(shown()).toBe(true)
  })

  it('hides while the visitor types into the demo form, not for a checkbox', async () => {
    await mountBar()
    await scrollPastHero()
    const input = document.createElement('input')
    const checkbox = Object.assign(document.createElement('input'), { type: 'checkbox' })
    document.body.append(input, checkbox)
    input.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    await nextTick()
    expect(shown()).toBe(false)
    input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
    checkbox.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    await nextTick()
    expect(shown()).toBe(true)
    input.remove()
    checkbox.remove()
  })

  it('never shows on a wider screen, where the hero and breadcrumb actions stay in reach', async () => {
    phone.matches = false
    await mountBar()
    await scrollPastHero()
    expect(shown()).toBe(false)
    expect(document.documentElement.style.scrollPaddingBottom).toBe('')
  })

  it('restores the page when it unmounts while shown', async () => {
    await mountBar()
    await scrollPastHero()
    wrapper!.unmount()
    wrapper = null
    expect(document.documentElement.style.scrollPaddingBottom).toBe('')
    expect(useState('template-sticky-cta-height').value).toBe(0)
  })
})
