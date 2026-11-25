// @vitest-environment nuxt
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { mockComponent, mockNuxtImport } from '@nuxt/test-utils/runtime'

const state = vi.hoisted(() => ({
  authenticated: false,
  localActor: false,
  selfHosted: false,
  publicRegistration: true,
  head: vi.fn(),
  seo: vi.fn(),
}))

mockNuxtImport('useCurrentActor', () => () => ({
  isAuthenticated: { value: state.authenticated },
  isLocalActorMode: { value: state.localActor },
}))
mockNuxtImport('useRuntimeConfig', () => () => ({
  public: { appName: 'Formy', appUrl: 'https://formy.test' },
}))
mockNuxtImport('useFeatureFlag', () => (key: string) => (
  key === 'self_hosted' ? state.selfHosted : state.publicRegistration
))
mockNuxtImport('useOpnSeoMeta', () => state.seo)
mockNuxtImport('useHead', () => state.head)
mockComponent('ToolsPriceQuoteGenerator', {
  template: '<div data-free-generator />',
})
mockComponent('ToolsBusinessNextStep', {
  props: ['slug'],
  template: '<div data-next-step :data-slug="slug" />',
})

import QuotePage from '~/pages/tools/price-quote-generator.vue'

const global = {
  stubs: {
    NuxtLink: { props: ['to'], template: '<a :data-to="JSON.stringify(to)"><slot /></a>' },
  },
}

beforeEach(() => {
  vi.clearAllMocks()
  state.authenticated = false
  state.localActor = false
  state.selfHosted = false
  state.publicRegistration = true
})

describe('quote page configured-workflow handoff', () => {
  it.each([
    ['guest', false, false, false, true, 'register'],
    ['authenticated', true, false, false, true, 'forms-create'],
    ['local actor', false, true, true, false, 'forms-create'],
    ['closed registration', false, false, true, false, 'login'],
  ])('retains quote intent for %s', async (_mode, authenticated, localActor, selfHosted, publicRegistration, destination) => {
    Object.assign(state, { authenticated, localActor, selfHosted, publicRegistration })
    const wrapper = mount(QuotePage, { global })
    await nextTick()
    const destinations = wrapper.findAll('#collect a[data-to]').map(link => JSON.parse(link.attributes('data-to')))
    expect(destinations).toContainEqual({
      name: destination,
      query: { template: 'price-quote-form-template', ref: 'tools_price_quote_generator' },
    })
    expect(wrapper.find('[data-free-generator]').exists()).toBe(true)
    expect(wrapper.get('a[href="#price-quote-generator"]').text()).toContain('יצירת הצעת מחיר עכשיו')
    expect(wrapper.attributes('dir')).toBe('rtl')
    expect(wrapper.get('[data-next-step]').attributes('data-slug')).toBe('price-quote-generator')
    wrapper.unmount()
  })

  // The 2026-11 audit cut the setup to two sentences and a link: the flow, what
  // the customer sees and what counts toward the quota live on
  // /features/quote-acceptance. The two boundaries stay on this page.
  it('keeps the two boundaries of the customer step and leaves its setup to the quote acceptance page', () => {
    const wrapper = mount(QuotePage, { global })
    const collect = wrapper.get('#collect')
    expect(collect.text()).toContain('שמירת ההצעה בטופס אינה חתימת הלקוח')
    expect(collect.text()).toContain('לא גבייה, ואינו מחייב מקדמה')
    expect(collect.findAll('ol')).toHaveLength(0)
    expect(collect.findAll('a').map(link => link.attributes('data-to'))).toContain(JSON.stringify('/features/quote-acceptance'))
    expect(wrapper.text()).not.toContain('עסקה סגורה')
    wrapper.unmount()
  })

  it('keeps the canonical clean and the FAQ schema identical to visible answers', () => {
    const wrapper = mount(QuotePage, { global })
    expect(state.seo.mock.calls[0][0].ogUrl.value).toBe('https://formy.test/tools/price-quote-generator')
    const scripts = state.head.mock.calls[0][0].script
    const faq = JSON.parse(scripts.find(script => script.key === 'price-quote-faq-jsonld').innerHTML.value)
    const visible = wrapper.findAll('#faq dl > div').map(item => ({
      question: item.get('dt').text(), answer: item.get('dd').text(),
    }))
    expect(faq.mainEntity.map(item => ({ question: item.name, answer: item.acceptedAnswer.text }))).toEqual(visible)
    expect(faq.mainEntity.at(-1).acceptedAnswer.text).toContain('אישור אינו מפעיל גבייה')
    wrapper.unmount()
  })
})
