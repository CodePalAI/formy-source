import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, nextTick, reactive, ref } from 'vue'
import { mount } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { useJourneyAnalytics } from '../../composables/useJourneyAnalytics'
import { useJourneyCta } from '../../composables/useJourneyCta'

const state = vi.hoisted(() => ({
  context: null, route: null, height: null, log: vi.fn(),
}))
mockNuxtImport('useRoute', () => () => state.route)
mockNuxtImport('useAmplitude', () => () => ({ logEvent: state.log }))
mockNuxtImport('useProductAnalyticsContext', () => () => state.context)
mockNuxtImport('useState', () => (key, init) => key === 'cookie-consent-height' ? state.height : ref(init?.()))

const details = { tool_id: 'price_quote', workflow_id: 'prepare_quote', placement: 'tool_next_step' }
let triggerIntersection = () => {}
const hitTest = vi.fn()
const initialHitTest = Object.getOwnPropertyDescriptor(document, 'elementFromPoint')
const mounted = []

beforeEach(() => {
  state.context = ref({ allowed: false, epoch: 'guest:0' })
  state.route = reactive({ path: '/tools/price-quote-generator' })
  state.height = ref(0)
  state.log.mockReset()
  hitTest.mockReset()
  Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: hitTest })
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback) { triggerIntersection = () => callback([]) }
    observe() {}
    unobserve() {}
    disconnect() {}
  })
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  vi.spyOn(window, 'getComputedStyle').mockImplementation(() => {
    const style = new CSSStyleDeclaration()
    style.opacity = '1'
    style.visibility = 'visible'
    style.display = 'block'
    return style
  })
})

afterEach(() => {
  mounted.splice(0).forEach(wrapper => wrapper.unmount())
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  if (initialHitTest) Object.defineProperty(document, 'elementFromPoint', initialHitTest)
  else Reflect.deleteProperty(document, 'elementFromPoint')
})

async function observer(trackClicks = true) {
  let record
  const component = defineComponent({
    setup() {
      const target = ref(null)
      record = useJourneyAnalytics('price_quote').record
      useJourneyCta(target, details, { trackClicks })
      return () => h('a', { ref: target, href: '/register', onClick: event => event.preventDefault() }, 'Choose a workflow')
    },
  })
  const wrapper = mount(component, { attachTo: document.body })
  mounted.push(wrapper)
  vi.spyOn(wrapper.element, 'getBoundingClientRect').mockReturnValue(new DOMRect(20, 20, 200, 44))
  hitTest.mockReturnValue(wrapper.element)
  await nextTick()
  return { wrapper, record }
}

describe('consented journey observations', () => {
  it('starts after consent, deduplicates views, and resets only for a new consent/actor epoch', async () => {
    const { wrapper } = await observer()
    triggerIntersection()
    expect(state.log).not.toHaveBeenCalled()
    state.context.value = { allowed: true, epoch: 'guest:1' }
    await nextTick()
    triggerIntersection()
    await wrapper.trigger('focus')
    expect(state.log).toHaveBeenCalledExactlyOnceWith('workflow_cta_viewed', {
      ...details, journey_version: 'formy-journey-v1',
    })
    state.context.value = { allowed: false, epoch: 'guest:2' }
    await nextTick()
    await wrapper.trigger('click', { button: 0 })
    expect(state.log).toHaveBeenCalledTimes(1)
    state.context.value = { allowed: true, epoch: 'creator:3' }
    await nextTick()
    expect(state.log).toHaveBeenCalledTimes(2)
  })

  it('waits while a CTA is overlaid, hidden, or outside its corresponding route', async () => {
    const { wrapper, record } = await observer()
    vi.mocked(document.elementFromPoint).mockReturnValue(document.body)
    state.context.value = { allowed: true, epoch: 'guest:1' }
    await nextTick()
    expect(state.log).not.toHaveBeenCalled()
    vi.mocked(document.elementFromPoint).mockReturnValue(wrapper.element)
    wrapper.element.setAttribute('hidden', '')
    triggerIntersection()
    expect(state.log).not.toHaveBeenCalled()
    wrapper.element.removeAttribute('hidden')
    state.route.path = '/login'
    state.height.value = 0
    await nextTick()
    expect(record('tool_print_requested', { placement: 'tool', output_format: 'print' })).toBe(false)
    expect(state.log).not.toHaveBeenCalled()
    state.route.path = '/tools/price-quote-generator'
    state.height.value = 1
    await nextTick()
    expect(state.log).toHaveBeenCalledTimes(1)
  })

  it('respects document visibility and records only primary or middle-button intent', async () => {
    const { wrapper } = await observer()
    vi.mocked(Object.getOwnPropertyDescriptor(document, 'visibilityState')!.get!).mockReturnValue('hidden')
    state.context.value = { allowed: true, epoch: 'guest:1' }
    await nextTick()
    expect(state.log).not.toHaveBeenCalled()
    vi.mocked(Object.getOwnPropertyDescriptor(document, 'visibilityState')!.get!).mockReturnValue('visible')
    triggerIntersection()
    await wrapper.trigger('click', { button: 2 })
    await wrapper.trigger('auxclick', { button: 2 })
    expect(state.log).toHaveBeenCalledTimes(1)
    await wrapper.trigger('click', { button: 0 })
    await wrapper.trigger('auxclick', { button: 1 })
    expect(state.log.mock.calls.map(([name]) => name)).toEqual([
      'workflow_cta_viewed', 'workflow_cta_clicked', 'workflow_cta_clicked',
    ])
  })

  it('never hands a fragment anchor to the IntersectionObserver and observes the element that replaces it', async () => {
    const observed = []
    vi.stubGlobal('IntersectionObserver', class {
      constructor(callback) { triggerIntersection = () => callback([]) }
      observe(el) {
        if (!(el instanceof Element)) throw new TypeError("Failed to execute 'observe' on 'IntersectionObserver': parameter 1 is not of type 'Element'.")
        observed.push(el)
      }
      unobserve() {}
      disconnect() {}
    })
    const FragmentCta = defineComponent({ setup: () => () => [h('span', 'Choose'), h('span', 'a workflow')] })
    const LinkCta = defineComponent({ setup: () => () => h('a', { href: '/register' }, 'Choose a workflow') })
    const shape = ref('fragment')
    const errors = []
    const wrapper = mount(defineComponent({
      setup() {
        const target = ref(null)
        useJourneyCta(target, details)
        return () => h(shape.value === 'fragment' ? FragmentCta : LinkCta, { ref: target, key: shape.value })
      },
    }), { attachTo: document.body, global: { config: { errorHandler: error => errors.push(error) } } })
    mounted.push(wrapper)
    state.context.value = { allowed: true, epoch: 'guest:1' }
    await nextTick()
    await nextTick()
    expect(errors).toEqual([])
    expect(observed).toEqual([])

    shape.value = 'link'
    await nextTick()
    await nextTick()
    expect(errors).toEqual([])
    expect(observed).toEqual([wrapper.find('a').element])
  })

  it('does not duplicate existing legacy click callbacks or pass entered data', async () => {
    const { wrapper, record } = await observer(false)
    state.context.value = { allowed: true, epoch: 'guest:1' }
    await nextTick()
    await wrapper.trigger('click', { button: 0 })
    expect(state.log).toHaveBeenCalledTimes(1)
    expect(record('tool_print_requested', {
      placement: 'tool', output_format: 'print', email: 'private@example.test', client_name: 'Private client', amount: 2500,
    })).toBe(true)
    expect(state.log.mock.lastCall).toEqual(['tool_print_requested', {
      journey_version: 'formy-journey-v1', tool_id: 'price_quote', placement: 'tool', output_format: 'print',
    }])
    state.context.value = { allowed: false, epoch: 'staff:2' }
    await nextTick()
    expect(record('tool_print_requested', { placement: 'tool', output_format: 'print' })).toBe(false)
    expect(state.log).toHaveBeenCalledTimes(2)
  })
})
