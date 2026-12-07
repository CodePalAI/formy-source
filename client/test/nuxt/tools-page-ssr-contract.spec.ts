import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it, vi } from 'vitest'
import { createSSRApp, defineComponent, h, nextTick } from 'vue'
import { renderToString } from 'vue/server-renderer'

import PriceQuoteGenerator from '../../components/tools/PriceQuoteGenerator.vue'
import SeveranceCalculator from '../../components/tools/SeveranceCalculator.vue'
import SignatureMaker from '../../components/tools/SignatureMaker.vue'
import SignatureVerifier from '../../components/tools/SignatureVerifier.vue'
import TaxCoordinationCalculator from '../../components/tools/TaxCoordinationCalculator.vue'
import TaxCreditPointsCalculator from '../../components/tools/TaxCreditPointsCalculator.vue'
import WorkHoursCalculator from '../../components/tools/WorkHoursCalculator.vue'

// Every /tools/{slug} page ranks for a "do it now" query whose answer IS the tool, so
// the tool has to exist in the HTML a crawler sees on first pass. That rules out
// <ClientOnly>: anything inside it is absent from the server-rendered document. It only
// works while the first render stays deterministic — no window/document/navigator
// outside an event handler or onMounted, no new Date(), and no Intl/toLocaleString on
// initial state — so this test renders each tool on the "server" and hydrates the
// result, and separately asserts that no tool page reintroduces the wrapper.
//
// The form-template pages hold the same line for the widgets they embed
// (pages/templates/[slug].vue): since its /tools page was retired, the tax coordination
// calculator lives on /templates/form-116 alone.
//
// Companion to test/nuxt/blog-tool-ssr-contract.spec.ts, which holds the same line for
// the tools embedded in blog posts. Since /tools/stamp-maker merged into
// /blog/digital-stamp-guide, the stamp maker is contracted there alone.
const TOOL_COMPONENTS: Record<string, unknown> = {
  ToolsPriceQuoteGenerator: PriceQuoteGenerator,
  ToolsSeveranceCalculator: SeveranceCalculator,
  ToolsSignatureMaker: SignatureMaker,
  ToolsSignatureVerifier: SignatureVerifier,
  ToolsTaxCoordinationCalculator: TaxCoordinationCalculator,
  ToolsTaxCreditPointsCalculator: TaxCreditPointsCalculator,
  ToolsWorkHoursCalculator: WorkHoursCalculator,
}

const PAGES_DIR = resolve(__dirname, '../../pages/tools')

// index.vue is the hub listing, not a tool page.
const toolPageFiles = readdirSync(PAGES_DIR)
  .filter(name => name.endsWith('.vue') && name !== 'index.vue')
  .sort()

const readPage = (file: string) => readFileSync(resolve(PAGES_DIR, file), 'utf8')

const TEMPLATE_PAGE = resolve(__dirname, '../../pages/templates/[slug].vue')

// A `Lazy` prefix still server-renders the tool (Nuxt renders lazy components on the
// server); it only splits the tool's code into its own chunk.
const toolsUsedBy = (source: string) =>
  [...new Set([...source.matchAll(/<(?:Lazy)?(Tools[A-Za-z0-9]+)[\s/>]/g)].map(match => match[1]))]

// This suite contracts the *interactive tool widgets*: the calculators and generators a
// crawler used to be served a "טוען…" placeholder instead of. Every assertion below is
// about interactive markup (>1000 chars of HTML containing an input/button/canvas) that
// hydrates cleanly when mounted standalone.
//
// ToolsBusinessNextStep is a static marketing block (a heading, a paragraph and two
// links) added by GEN-TOOLSFUNNEL so no tool page is a dead end. It has no interactive
// markup to contract, and it depends on Nuxt composables (useCurrentActor,
// useFeatureFlag) that are not available to a bare createSSRApp, so it cannot be mounted
// in isolation here. Its own contract — that it renders on every tool page with a real
// commercial destination and a signup path — lives in
// test/unit/tool-funnel-contract.test.ts.
//
// ToolsSuccessBridge is the optional next step a tool reveals only after its own result
// (a PNG export, a print document). It is absent from the server HTML by design and is
// contracted by test/nuxt/signature-maker-handoff.spec.ts and
// test/nuxt/price-quote-handoff.spec.ts.
const NON_WIDGET_TOOL_COMPONENTS = new Set(['ToolsBusinessNextStep', 'ToolsSuccessBridge'])

// The Nuxt test environment registers the real NuxtLink globally, which needs a router.
// Stubbing RouterLink keeps both render passes identical and the output quiet.
const LinkStub = defineComponent({
  name: 'LinkStub',
  props: { to: { type: [String, Object], default: '' } },
  setup: (props, { slots }) => () => h('a', { href: typeof props.to === 'string' ? props.to : '#' }, slots.default?.()),
})

const withStubs = (app: ReturnType<typeof createSSRApp>) =>
  app.component('NuxtLink', LinkStub).component('RouterLink', LinkStub)

const templatePageTools = toolsUsedBy(readFileSync(TEMPLATE_PAGE, 'utf8'))
  .filter(tool => !NON_WIDGET_TOOL_COMPONENTS.has(tool))
  .sort()

const declaredTools = [...new Set([
  ...toolPageFiles.flatMap(file => toolsUsedBy(readPage(file))),
  ...templatePageTools,
])]
  .filter(tool => !NON_WIDGET_TOOL_COMPONENTS.has(tool))
  .sort()

describe('standalone /tools pages server-render their tool', () => {
  it('finds tool pages to check', () => {
    expect(toolPageFiles.length).toBeGreaterThan(0)
    expect(declaredTools.length).toBeGreaterThan(0)
  })

  it('has a component mapping for every <Tools*> used by a tool page or a template page', () => {
    expect(declaredTools).toEqual(Object.keys(TOOL_COMPONENTS).sort())
  })

  it('renders the tax coordination calculator on /templates/form-116, outside <ClientOnly>', () => {
    const source = readFileSync(TEMPLATE_PAGE, 'utf8')
    expect(templatePageTools).toContain('ToolsTaxCoordinationCalculator')
    // Lazy, so the other templates' page chunk leaves it out; hydrated when it nears
    // the viewport. Never <ClientOnly>: the server HTML keeps the whole calculator.
    expect(source).toContain('<LazyToolsTaxCoordinationCalculator v-if="isForm116Template" :hydrate-on-visible="belowFoldHydration" />')
    expect(source, 'pages/templates/[slug].vue wraps content in <ClientOnly>').not.toContain('<ClientOnly')
  })

  it.each(toolPageFiles)('%s does not hide its tool behind <ClientOnly>', (file) => {
    const source = readPage(file)
    expect(source, `${file} wraps content in <ClientOnly>, which removes it from the crawlable HTML`).not.toContain('<ClientOnly')
    expect(source, `${file} still ships a "טוען…" loading fallback as its crawlable content`).not.toContain('טוען את')
  })

  it.each(declaredTools)('%s renders on the server and hydrates without a mismatch', async (tool) => {
    const component = TOOL_COMPONENTS[tool]
    expect(component, `no component mapped for "${tool}"`).toBeTruthy()

    const html = await renderToString(withStubs(createSSRApp(component)))
    // The point of the contract: the interactive markup a crawler was previously
    // shown a "טוען…" placeholder instead of is really in the server HTML.
    expect(html.length).toBeGreaterThan(1000)
    expect(html, `${tool} server-rendered no interactive markup`).toMatch(/<(input|select|textarea|button|canvas)\b/)

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})

    const container = document.createElement('div')
    container.innerHTML = html
    document.body.appendChild(container)

    const app = withStubs(createSSRApp(component))
    app.mount(container, true)

    const messages = [...warn.mock.calls, ...error.mock.calls]
      .map(args => args.map(String).join(' '))
      .filter(message => /hydrat/i.test(message))

    app.unmount()
    container.remove()
    warn.mockRestore()
    error.mockRestore()

    expect(messages, `hydration mismatch in ${tool}:\n${messages.join('\n')}`).toEqual([])
  })

  it.each(declaredTools)('%s renders the same HTML no matter what the clock says', async (tool) => {
    const component = TOOL_COMPONENTS[tool]
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(new Date('2026-01-15T02:30:00Z'))
      const first = await renderToString(withStubs(createSSRApp(component)))
      vi.setSystemTime(new Date('2027-08-02T21:45:00Z'))
      const second = await renderToString(withStubs(createSSRApp(component)))
      expect(second, `${tool} bakes the render-time date into its first render`).toEqual(first)
    } finally {
      vi.useRealTimers()
    }
  })

  it('ToolsPriceQuoteGenerator hydrates cleanly for a visitor with a saved business profile', async () => {
    // Sentinel values that appear nowhere in the component (its own placeholders use
    // "514123456"), so a match can only come from localStorage.
    window.localStorage.setItem(
      'formy-price-quote-provider-v1',
      JSON.stringify({ name: 'עסק לבדיקת הידרציה', businessId: '999888777', address: 'הרצל 1, תל אביב', phone: '03-1234567', email: 'hello@studio.co.il', logo: '' }),
    )

    try {
      const html = await renderToString(withStubs(createSSRApp(PriceQuoteGenerator)))
      expect(html, 'the server rendered a value only the browser could know').not.toContain('999888777')
      expect(html, 'the server rendered a value only the browser could know').not.toContain('עסק לבדיקת הידרציה')

      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const error = vi.spyOn(console, 'error').mockImplementation(() => {})

      const container = document.createElement('div')
      container.innerHTML = html
      document.body.appendChild(container)

      const app = withStubs(createSSRApp(PriceQuoteGenerator))
      app.mount(container, true)

      const messages = [...warn.mock.calls, ...error.mock.calls]
        .map(args => args.map(String).join(' '))
        .filter(message => /hydrat/i.test(message))

      app.unmount()
      container.remove()
      warn.mockRestore()
      error.mockRestore()

      expect(messages, `hydration mismatch:\n${messages.join('\n')}`).toEqual([])
    } finally {
      window.localStorage.removeItem('formy-price-quote-provider-v1')
    }
  })

  it('ToolsPriceQuoteGenerator still fills the quote date once it is on the client', async () => {
    // The date moved out of setup and into onMounted to keep the first render
    // deterministic; this asserts the user-visible behaviour did not move with it.
    const container = document.createElement('div')
    document.body.appendChild(container)

    const app = withStubs(createSSRApp(PriceQuoteGenerator))
    app.mount(container)
    await nextTick()

    const dateInputs = [...container.querySelectorAll<HTMLInputElement>('input[type="date"]')]
    expect(dateInputs.length).toBe(2)
    for (const input of dateInputs) expect(input.value).toMatch(/^\d{4}-\d{2}-\d{2}$/)

    app.unmount()
    container.remove()
  })
})
