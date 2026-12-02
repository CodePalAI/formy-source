import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, reactive, unref } from 'vue'
import { renderToString } from '@vue/test-utils'
import { mockComponent, mockNuxtImport } from '@nuxt/test-utils/runtime'
import { createI18n } from 'vue-i18n'
import he from '../../i18n/lang/he.json'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix'
import PricingPage from '../../pages/pricing.vue'
import PricingTiers from '../../components/pricing/Tiers.vue'

// The /pricing page's server-rendered contract: what a crawler, a link from an
// email and a visitor without JavaScript all get before anything hydrates.

const flags = reactive({ selfHosted: false })
const heads = vi.hoisted(() => [] as Array<{ script?: Array<{ key?: string, innerHTML?: unknown }> }>)

mockNuxtImport('useCurrentActor', () => () => ({
  isAuthenticated: computed(() => false),
  isLocalActorMode: computed(() => false),
}))
mockNuxtImport('useFeatureFlag', () => (key: string, fallback = false) =>
  key === 'self_hosted' ? flags.selfHosted : key === 'allow_public_registration' ? false : fallback)
mockNuxtImport('useFeatureFlagRef', () => (_key: string, fallback: unknown) => computed(() => fallback))
mockNuxtImport('useOpnSeoMeta', () => () => {})
mockNuxtImport('useHead', () => (input: (typeof heads)[number]) => { heads.push(input) })
mockNuxtImport('useRouter', () => () => ({ hasRoute: (name: string) => name === 'home' }))
mockComponent('NuxtLink', async () => {
  const { defineComponent, h } = await import('vue')
  return defineComponent({
    props: { to: { type: [String, Object], required: true }, custom: Boolean },
    setup(props, { slots }) {
      return () => {
        const target = props.to as string | { name?: string, path?: string, query?: Record<string, string> }
        const path = typeof target === 'string' ? target : target.path || `/${target.name}`
        const query = typeof target === 'string' ? '' : new URLSearchParams(target.query || {}).toString()
        const href = path + (query ? `?${query}` : '')
        return props.custom ? slots.default?.({ href, navigate: () => {} }) : h('a', { href }, slots.default?.())
      }
    },
  })
})

const render = async () => new DOMParser().parseFromString(await renderToString(PricingPage), 'text/html')

// The JSON-LD nodes the page hands to useHead, as a crawler reads them.
const jsonLd = (key: string) => {
  const script = heads.flatMap(input => input.script || []).find(entry => entry.key === key)
  return JSON.parse(String(unref(script?.innerHTML)))
}
const productJsonLd = () => jsonLd('pricing-product-jsonld')
const faqJsonLd = () => jsonLd('pricing-faq-jsonld')
const shekels = (value: number | string) => `₪${Number(value).toLocaleString('en-US')}`
const statesPrice = (text: string, price: string) => new RegExp(`${price}(?![\\d.,])`).test(text.replace(/\s+/g, ' '))

const translations = createI18n({ legacy: false, locale: 'he', messages: { he } })

// Production serves the MCP connection (Terraform's mcp_enabled sets
// NUXT_PUBLIC_MCP_ENABLED); the test environment leaves it off.
const config = useRuntimeConfig()
const mcp = config.public.mcp

beforeEach(() => {
  heads.length = 0
  config.public.mcp = { ...mcp, enabled: true }
  vi.stubGlobal('useI18n', () => translations.global)
})
afterEach(() => {
  flags.selfHosted = false
  config.public.mcp = mcp
  vi.unstubAllGlobals()
})

describe('the pricing page as the server sends it', () => {
  it('leads with one heading, four plans, the strip and four trust points', async () => {
    const page = await render()
    expect(page.querySelectorAll('h1')).toHaveLength(1)
    expect(page.querySelectorAll('.tier-card')).toHaveLength(4)
    expect([...page.querySelectorAll('.tier-card')].every(card => card.querySelectorAll('.tier-line').length === 4)).toBe(true)
    expect(page.querySelector('#tier-enterprise.tier-strip')).not.toBeNull()
    expect(page.querySelectorAll('[data-testid="pricing-trust"] li')).toHaveLength(4)
    expect(page.querySelector('[data-testid="pricing-trust"] a[href="/refund-policy"]')).not.toBeNull()
  })

  it('shows on the cards, unfolded, every price its Product offers quote', async () => {
    const page = await render()
    const offers: Array<{ price: string }> = productJsonLd().offers
    expect(offers.length).toBeGreaterThan(4)
    const cards = [...page.querySelectorAll('#plans .tier-card')]
    expect(cards.some(card => card.closest('[hidden]'))).toBe(false)
    const shown = cards.map(card => card.textContent || '').join(' | ')
    for (const offer of offers) expect(statesPrice(shown, shekels(offer.price)), offer.price).toBe(true)
  })

  it.each([true, false])('keeps both prices on every paid card (annual billing on screen: %s)', async (yearly) => {
    const doc = new DOMParser().parseFromString(await renderToString(PricingTiers, { props: { modelValue: yearly } }), 'text/html')
    for (const key of ['lite', 'basic', 'pro']) {
      const { monthly, yearly: annual } = FALLBACK_PLAN_MATRIX.tiers[key as 'lite' | 'basic' | 'pro'].price
      const [onScreen, other] = yearly ? [annual, monthly] : [monthly, annual]
      const card = doc.querySelector(`#tier-${key} .tier-card`)!
      expect(card.querySelector('.tier-amount')!.textContent).toBe(shekels(onScreen))
      expect(card.querySelector('[data-testid="pricing-other-cycle"]')!.textContent!.replace(/\s+/g, ' ').trim())
        .toBe(`${shekels(other)} ${translations.global.t(yearly ? 'pricing.cards.billed.monthly' : 'pricing.cards.billed.yearly')}`)
    }
    // Free costs the same on both cycles, so it has no second price.
    expect(doc.querySelector('#tier-free [data-testid="pricing-other-cycle"]')).toBeNull()
  })

  it('keeps the comparison and the callback form in the document, folded', async () => {
    const page = await render()
    const fold = page.getElementById('compare-fold')!
    expect(fold.hasAttribute('hidden')).toBe(true)
    expect(fold.querySelector('#compare table')).not.toBeNull()
    const quote = page.getElementById('org-quote')!
    expect(quote.hasAttribute('hidden')).toBe(true)
    expect(quote.querySelector('[data-testid="org-quote-form"]')).not.toBeNull()
    const strip = page.querySelector('[data-testid="pricing-org-quote"]')!
    expect(strip.getAttribute('aria-controls')).toBe('org-quote')
    expect(strip.getAttribute('aria-expanded')).toBe('false')
    const toggle = page.querySelector('[data-testid="pricing-compare-toggle"]')!
    expect(toggle.getAttribute('href')).toBe('#compare')
    expect(toggle.getAttribute('aria-controls')).toBe('compare-fold')
  })

  it('folds at most nine answers, each under the id its links use', async () => {
    const page = await render()
    const ids = [...page.querySelectorAll('#faq details')].map(item => item.id)
    expect(ids).toEqual(['faq-free', 'faq-signed-docs', 'faq-quota-counts', 'faq-trial', 'faq-annual', 'faq-seats', 'faq-ai-assistants', 'faq-discount', 'faq-cancel', 'faq-checkout'])
    expect([...page.querySelectorAll('#faq details')].some(item => item.hasAttribute('open'))).toBe(false)
    // Links to the sections these answers replaced land inside them.
    expect(page.querySelector('#faq-checkout #before-you-pay')).not.toBeNull()
    expect(page.querySelector('#faq-discount #nonprofit-discount')).not.toBeNull()
    // The annual pools are quoted from the matrix, not typed in.
    expect(page.querySelector('#faq-annual')!.textContent).toMatch(/1,800/)
    expect(page.querySelector('#faq-discount [data-testid="pricing-nonprofit-register"]')!.getAttribute('href')).toBe('/register?ref=pricing_nonprofit')
  })

  it('gives the FAQPage structured data the questions and answers on the page, word for word', async () => {
    const page = await render()
    const shown = [...page.querySelectorAll('#faq details')].map(item => ({
      question: item.querySelector('.pp-faq__q > span:not(.pp-faq__alias)')!.textContent,
      answer: item.querySelector('.pp-faq__a > p')!.textContent,
    }))
    const structured = faqJsonLd().mainEntity.map((entry: any) => ({ question: entry.name, answer: entry.acceptedAnswer.text }))
    expect(structured).toEqual(shown)
  })

  it('answers whether Claude and ChatGPT connect, and links where to start', async () => {
    const page = await render()
    const item = page.getElementById('faq-ai-assistants')!
    expect(item.querySelector('summary')!.textContent!.trim()).toBe(translations.global.t('pricing.faq.items.ai_assistants.question'))
    // A Hebrew prefix stays on the line of its Latin word.
    expect([...item.querySelectorAll('summary bdi')].map(node => node.textContent)).toEqual(['ל-Claude', 'ל-ChatGPT?'])
    expect([...item.querySelectorAll('.pp-faq__a a.pp-link')].map(link => link.getAttribute('href')))
      .toEqual(['/settings/mcp', '/help/connect-chatgpt-or-claude', '/features/ai-assistants'])
    const answer = item.querySelector('.pp-faq__a > p')!.textContent!
    expect(answer).toContain('כולל החינמי, בלי תוספת תשלום')
    // Production runs authority generation 1 (see test/support/authority-generation.ts):
    // drafts only, publishing on approval, never a published form.
    expect(answer).toContain('יוצר טיוטות של טפסים ועורך אותן')
    expect(answer).toContain('לא עורך טופס שכבר פורסם')
    // The link markup is read, never shown.
    expect(answer).not.toMatch(/[[\]()]/)
    // The comparison lists the connection on every plan, with the rows that
    // read the same everywhere.
    const plans = page.querySelectorAll('#compare thead th[scope="col"]').length - 1
    const row = [...page.querySelectorAll('#compare tbody tr')].find(tr => tr.querySelector('th[scope="row"]')?.textContent?.includes('ChatGPT'))!
    expect(row.querySelector('th[scope="row"]')!.textContent!.trim()).toBe('חיבור ל-Claude ול-ChatGPT')
    expect(row.getAttribute('data-same')).toBe('true')
    expect(row.querySelectorAll('.cmp-yes')).toHaveLength(plans)
  })

  it('says nothing about Claude or ChatGPT where the installation does not serve MCP', async () => {
    config.public.mcp = { ...mcp, enabled: false }
    const page = await render()
    expect(page.getElementById('faq-ai-assistants')).toBeNull()
    // Nine since 26 Nov 2026, when the sweep added the quota-counts question (faq-quota-counts).
    expect(page.querySelectorAll('#faq details')).toHaveLength(9)
    expect(JSON.stringify(faqJsonLd())).not.toContain('ChatGPT')
    expect(page.getElementById('compare')!.textContent).not.toContain('ChatGPT')
  })

  it('sells nothing on a self-hosted install', async () => {
    flags.selfHosted = true
    const page = await render()
    expect(page.querySelectorAll('.tier-card')).toHaveLength(4)
    expect(page.querySelector('#tier-enterprise')).toBeNull()
    expect(page.getElementById('org-quote')).toBeNull()
    expect(page.querySelector('[data-testid="pricing-trust"]')).toBeNull()
    expect(page.getElementById('compare-fold')).toBeNull()
    expect(page.getElementById('faq-checkout')).toBeNull()
    expect(page.querySelector('[data-testid="pricing-trial-note"]')).toBeNull()
    expect([...page.querySelectorAll('.tier-cta')].every(link => link.getAttribute('href')!.startsWith('/login?'))).toBe(true)
  })
})
