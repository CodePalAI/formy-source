import { describe, expect, it, vi } from 'vitest'
import { createSSRApp, defineComponent, h } from 'vue'
import { renderToString } from 'vue/server-renderer'

import { blogPosts } from '../../data/seo/blog-posts.js'
import { RENTAL_EXTENSION_PDF_PATH } from '../../data/seo/rental-extension-appendix.js'
import { RENTAL_GUARANTEE_PDF_PATH } from '../../data/seo/rental-guarantee-letter.js'
import PdfSigner from '../../components/tools/PdfSigner.vue'
import RentalExtensionAppendix from '../../components/tools/RentalExtensionAppendix.vue'
import RentalGuaranteeLetter from '../../components/tools/RentalGuaranteeLetter.vue'
import SeveranceCalculator from '../../components/tools/SeveranceCalculator.vue'
import SignatureMaker from '../../components/tools/SignatureMaker.vue'
import StampMaker from '../../components/tools/StampMaker.vue'
import TaxCreditPointsCalculator from '../../components/tools/TaxCreditPointsCalculator.vue'

// pages/blog/[slug].vue renders these components WITHOUT <ClientOnly>, because the
// posts that embed them rank for queries whose intent is the tool itself, so the tool
// has to exist in the HTML a crawler sees on first pass. That only works while the
// first render stays deterministic: no window/document/navigator outside an event
// handler or onMounted, no new Date(), and no Intl/toLocaleString on initial state.
// This test renders each tool on the "server" and hydrates the result, so any
// component that breaks the contract fails here instead of 500-ing a live blog post.
const TOOL_COMPONENTS: Record<string, unknown> = {
  'signature-maker': SignatureMaker,
  'pdf-signer': PdfSigner,
  'stamp-maker': StampMaker,
  'rental-extension-appendix': RentalExtensionAppendix,
  'rental-guarantee-letter': RentalGuaranteeLetter,
  'tax-credit-points-calculator': TaxCreditPointsCalculator,
  'severance-calculator': SeveranceCalculator,
}

// The Nuxt test environment registers the real NuxtLink globally, which needs a router.
// Stubbing RouterLink keeps both render passes identical and the output quiet.
const LinkStub = defineComponent({
  name: 'LinkStub',
  props: { to: { type: [String, Object], default: '' } },
  setup: (props, { slots }) => () => h('a', { href: typeof props.to === 'string' ? props.to : '#' }, slots.default?.()),
})

const withStubs = (app: ReturnType<typeof createSSRApp>) =>
  app.component('NuxtLink', LinkStub).component('RouterLink', LinkStub)

const declaredTools = [...new Set(blogPosts.map(post => post.interactiveTool).filter(Boolean))]

describe('blog interactive tools are server-renderable', () => {
  it('has a component mapping for every interactiveTool declared in blog-posts.js', () => {
    expect(declaredTools.sort()).toEqual(Object.keys(TOOL_COMPONENTS).sort())
  })

  it.each(declaredTools)('%s renders on the server and hydrates without a mismatch', async (tool) => {
    const component = TOOL_COMPONENTS[tool]
    expect(component, `no component mapped for interactiveTool "${tool}"`).toBeTruthy()

    const html = await renderToString(withStubs(createSSRApp(component)))

    // Asserts the contract that matters rather than the tag name. These roots
    // are plain <div>s: a widget card should not be a landmark, and as
    // <section aria-labelledby> they became a second region whose accessible
    // name duplicated the page <h1> (axe landmark-unique). What must hold is
    // that a single root renders, carries the anchor id blog posts deep-link
    // to, and contains a real heading — i.e. actual content, not an empty
    // shell.
    expect(html).toMatch(/^<(?:div|section)\b[^>]*\sid="[a-z0-9-]+"/)
    expect(html).toContain('<h2')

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

  // The lease-extension appendix is the one tool whose search intent is a *file*
  // ('טופס הארכת חוזה שכירות pdf' — 52 imp / 5 clicks / pos 7.9 in the 28d to
  // 2026-07-28, the property's best-converting query). The download therefore has to
  // be a real <a href download> in the server-rendered HTML: a JS-only click handler
  // would leave the PDF undiscoverable to a crawler and unusable before hydration.
  it('rental-extension-appendix ships a crawlable <a download> to the static PDF', async () => {
    const html = await renderToString(withStubs(createSSRApp(RentalExtensionAppendix)))
    expect(html).toContain(RENTAL_EXTENSION_PDF_PATH)
    expect(html).toMatch(new RegExp(`<a[^>]+href="${RENTAL_EXTENSION_PDF_PATH}"[^>]*download=`))
  })

  // Same intent on the guarantor guide: 'כתב ערבות לשכירות' asks for the document.
  it('rental-guarantee-letter ships a crawlable <a download> to the static PDF', async () => {
    const html = await renderToString(withStubs(createSSRApp(RentalGuaranteeLetter)))
    expect(html).toMatch(new RegExp(`<a[^>]+href="${RENTAL_GUARANTEE_PDF_PATH}"[^>]*download=`))
  })
})
