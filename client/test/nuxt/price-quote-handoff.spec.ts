// @vitest-environment nuxt
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, defineComponent, h, nextTick, toValue, type PropType } from 'vue'
import { mount, renderToString } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { createHead } from '@unhead/vue/server'
import QuotePage from '../../pages/tools/price-quote-generator.vue'
import PriceQuoteGenerator from '../../components/tools/PriceQuoteGenerator.vue'
import SuccessBridge from '../../components/tools/SuccessBridge.vue'

const state = vi.hoisted(() => ({
  authenticated: false, local: false, selfHosted: false, registration: false,
  journey: vi.fn(),
  cta: vi.fn(),
  print: vi.fn(),
}))
mockNuxtImport('useCurrentActor', () => () => ({
  isAuthenticated: computed(() => state.authenticated),
  isLocalActorMode: computed(() => state.local),
}))
mockNuxtImport('useFeatureFlag', () => (name: string) =>
  name === 'self_hosted' ? state.selfHosted : state.registration)
mockNuxtImport('useRuntimeConfig', () => () => ({
  public: { appUrl: 'https://formy.test', appName: 'Formy', seo: { defaultLocale: 'he_IL' } },
}))
mockNuxtImport('useRoute', () => () => ({ path: '/tools/price-quote-generator', query: {} }))
mockNuxtImport('useJourneyAnalytics', () => () => ({ record: state.journey }))
mockNuxtImport('useJourneyCta', () => (...args: unknown[]) => state.cta(...args))
vi.mock('~/lib/browser/print-document.js', () => ({
  printLocalDocument: (html: string, handlers: { onReady: () => void, onRequested: () => void, onError: (reason: string) => void }) =>
    state.print(html, handlers),
}))

type LinkTarget = string | { name: string, query?: Record<string, string> }
const LinkStub = defineComponent({
  name: 'NuxtLink',
  props: { to: { type: [String, Object] as PropType<LinkTarget>, required: true } },
  setup: (props, { slots }) => () => {
    const target = props.to
    const path = typeof target === 'string' ? target : target.name === 'forms-create' ? '/forms/create' : `/${target.name}`
    const query = typeof target === 'object' && target.query ? `?${new URLSearchParams(target.query)}` : ''
    return h('a', { href: path + query, onClick: (event: MouseEvent) => event.preventDefault() }, slots.default?.())
  },
})

const globalOptions = () => ({
  stubs: { NuxtLink: LinkStub, ToolsPriceQuoteGenerator: PriceQuoteGenerator, ToolsSuccessBridge: SuccessBridge },
  plugins: [createHead()],
})
const privateClient = 'SYNTHETIC-PRIVATE-CLIENT'
const wrappers: ReturnType<typeof mount>[] = []

function mountPage() {
  const wrapper = mount(QuotePage, { attachTo: document.body, global: globalOptions() })
  wrappers.push(wrapper)
  return wrapper
}

async function fillAndPrint(wrapper: ReturnType<typeof mount>) {
  const generator = wrapper.get('#price-quote-generator')
  const clientInput = generator.findAll('input[type="text"]').find(input => /לקוח/.test(input.element.closest('label, div')?.textContent || ''))
  await clientInput?.setValue(privateClient)
  await generator.get('input[placeholder="תיאור המוצר או השירות"]').setValue('SYNTHETIC-ITEM')
  const price = generator.findAll('label').find(label => label.text().includes('מחיר ליחידה'))
  await price?.get('input').setValue('100')
  const print = generator.findAll('button').find(button => button.text().includes('הורדה / הדפסה כ-PDF'))
  if (!print) throw new Error('Missing the free print action')
  await print.trigger('click')
  await nextTick()
}

beforeEach(() => {
  Object.assign(state, { authenticated: false, local: false, selfHosted: false, registration: false })
  state.journey.mockReset()
  state.cta.mockReset()
  state.print.mockReset()
  state.print.mockImplementation((_html, handlers) => {
    handlers.onReady()
    handlers.onRequested()
    return () => {}
  })
})

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount())
  document.body.innerHTML = ''
})

describe('price-quote generator post-print bridge', () => {
  it('is absent from the server-rendered page while the generator itself stays crawlable', async () => {
    const html = await renderToString(QuotePage, { global: globalOptions() })
    const body = new DOMParser().parseFromString(html, 'text/html')
    expect(body.querySelector('#price-quote-generator')).not.toBeNull()
    expect(body.querySelector('[data-testid="price-quote-handoff"]')).toBeNull()
    expect(body.querySelector('[data-testid="price-quote-handoff-root"] [role="status"]')?.textContent?.trim()).toBe('')
    expect(body.querySelectorAll('h1')).toHaveLength(1)
  })

  it('appears only after the print document is ready, announces it once and transfers nothing', async () => {
    const wrapper = mountPage()
    expect(wrapper.find('[data-testid="price-quote-handoff"]').exists()).toBe(false)
    await fillAndPrint(wrapper)
    expect(state.print).toHaveBeenCalledOnce()
    const bridge = wrapper.get('[data-testid="price-quote-handoff"]')
    expect(bridge.get('h3').text()).toBe('רוצים שהלקוח יאשר ויחתום אונליין?')
    expect(bridge.attributes('aria-labelledby')).toBe('price-quote-handoff-heading')
    expect(bridge.text()).toContain('הפרטים שמילאתם כאן לא מועברים')
    expect(bridge.text()).toContain('המחולל נשאר חינמי וללא הרשמה')
    expect(bridge.findAll('ol > li')).toHaveLength(3)
    expect(wrapper.findAll('[role="status"]').filter(node => node.text() === 'ההצעה נפתחה להדפסה ולשמירה כקובץ PDF.')).toHaveLength(1)
    const primary = bridge.get('[data-testid="price-quote-business-start"]')
    expect(primary.attributes('href')).toBe('/register?template=price-quote-form-template&ref=tools_price_quote_generator')
    expect(bridge.get('a[href="/features/quote-acceptance"]').exists()).toBe(true)
    for (const link of bridge.findAll('a')) expect(link.attributes('href')).not.toContain(privateClient)
    expect(state.journey).toHaveBeenCalledWith('tool_result_ready', { placement: 'tool', output_format: 'print' })
    expect(JSON.stringify(state.journey.mock.calls)).not.toContain(privateClient)
    expect(state.cta.mock.calls.map(call => toValue(call[1]))).toContainEqual({
      tool_id: 'price_quote', workflow_id: 'prepare_quote', placement: 'post_export',
    })
  })

  it('stays hidden when the browser cannot open the print document', async () => {
    state.print.mockImplementation((_html, handlers) => {
      handlers.onError('print_unavailable')
      return () => {}
    })
    const wrapper = mountPage()
    await fillAndPrint(wrapper)
    expect(wrapper.get('#price-quote-generator [role="alert"]').text()).toContain('הדפדפן לא הצליח לפתוח את ההדפסה')
    expect(wrapper.find('[data-testid="price-quote-handoff"]').exists()).toBe(false)
    expect(state.journey).toHaveBeenCalledExactlyOnceWith('tool_action_failed', { placement: 'tool', blocked_reason: 'print_unavailable' })
  })

  it('stays hidden when the print call fails after the document was prepared', async () => {
    state.print.mockImplementation((_html, handlers) => {
      handlers.onReady()
      handlers.onError('print_unavailable')
      return () => {}
    })
    const wrapper = mountPage()
    await fillAndPrint(wrapper)
    expect(wrapper.get('#price-quote-generator [role="alert"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="price-quote-handoff"]').exists()).toBe(false)
    expect(wrapper.findAll('[role="status"]').map(node => node.text()).join('')).toBe('')
  })

  it.each([
    [{}, 'register'],
    [{ authenticated: true }, 'forms/create'],
    [{ local: true }, 'forms/create'],
    [{ selfHosted: true }, 'login'],
    [{ selfHosted: true, registration: true }, 'register'],
  ])('keeps the quote template intent for %j', async (actor, path) => {
    Object.assign(state, actor)
    const wrapper = mountPage()
    await fillAndPrint(wrapper)
    expect(wrapper.get('[data-testid="price-quote-business-start"]').attributes('href'))
      .toBe(`/${path}?template=price-quote-form-template&ref=tools_price_quote_generator`)
  })
})
