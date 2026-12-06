import { afterEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, type PropType } from 'vue'
import { enableAutoUnmount, renderToString } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { createHead, renderSSRHead } from '@unhead/vue/server'
import DocumentStudioPage from '../../pages/features/document-studio.vue'
enableAutoUnmount(afterEach)

mockNuxtImport('useRuntimeConfig', () => () => ({
  public: { appUrl: 'https://formy.co.il', appName: 'Formy', seo: { defaultLocale: 'he_IL' } },
}))
mockNuxtImport('useRoute', () => () => ({ path: '/features/document-studio' }))
mockNuxtImport('useHead', async () => (await import('@unhead/vue')).useHead)
mockNuxtImport('useSeoMeta', async () => (await import('@unhead/vue')).useSeoMeta)
mockNuxtImport('opnFetch', () => vi.fn())
mockNuxtImport('useMarketingConversions', () => () => ({ track: vi.fn() }))
mockNuxtImport('useAttribution', () => () => ({ getPayload: () => ({}) }))
vi.mock('~/composables/useSubdomainRedirect', () => ({
  useSubdomainRedirect: () => ({ shouldRedirect: () => false }),
}))

const LinkStub = defineComponent({
  name: 'NuxtLink',
  props: { to: { type: [String, Object] as PropType<string | { name?: string, path?: string }>, default: '' } },
  setup: (props, { slots }) => () => {
    const target = props.to
    const href = typeof target === 'string' ? target : target.path || `/${target.name || ''}`
    return h('a', { href }, slots.default?.())
  },
})

async function renderPage() {
  const head = createHead()
  const html = await renderToString(DocumentStudioPage, {
    global: { stubs: { NuxtLink: LinkStub, LandingSceneCta: true }, plugins: [head] },
  })
  const { headTags } = await renderSSRHead(head)
  return new DOMParser().parseFromString(`<html><head>${headTags}</head><body>${html}</body></html>`, 'text/html')
}

function jsonLd(document: Document) {
  return [...document.querySelectorAll('script[type="application/ld+json"]')]
    .map((script) => JSON.parse(script.textContent || '{}'))
}

const serializedHasNoSpeakable = (nodes: unknown[]) => !JSON.stringify(nodes).includes('speakable')

describe('/features/document-studio', () => {
  it('server-renders one h1, an answer-first summary and the honest pilot status', async () => {
    const document = await renderPage()
    const hero = document.querySelector('section[aria-labelledby="studio-hero-heading"]')!

    expect(document.querySelectorAll('h1')).toHaveLength(1)
    expect(hero.textContent).toContain('קובץ המקור אף פעם לא נדרס')
    expect(hero.textContent).toContain('פיילוט לארגונים, בתיאום מראש')
    expect(hero.textContent).toContain('אין לו מחיר מפורסם')
    expect(hero.querySelector('a[href="#contact"]')).not.toBeNull()
    expect(hero.querySelector('a[href="/blog/bulk-update-pdf-word-forms"]')).not.toBeNull()
    // The English name appears once in the visible page, for entity matching.
    expect(document.body.textContent!.match(/Document Studio/g)).toHaveLength(1)
  })

  it('states the boundaries, including the logo, version-date and article limits', async () => {
    const limits = (await renderPage()).querySelector('#limits')!.textContent!
    expect(limits).toContain('לוגו')
    expect(limits).toContain('תאריך הגרסה')
    expect(limits).toContain('המוקד העירייה')
    expect(limits).toContain('אינו בודק ואינו מאשר נגישות')
    expect(limits).toContain('אינו ייעוץ משפטי')
  })

  it('describes storage and what the model receives the way /about and the privacy policy do', async () => {
    const data = (await renderPage()).querySelector('#data')!
    expect(data.textContent).toContain('us-east-1')
    expect(data.textContent).toContain('OpenAI')
    expect(data.textContent).toContain('לא הטקסט של הטפסים')
    expect(data.querySelector('a[href="/privacy-policy#ai"]')).not.toBeNull()
  })

  it('prefills the contact form subject', async () => {
    const document = await renderPage()
    const subject = document.querySelector<HTMLInputElement>('#lpc-subject')
    expect(subject?.getAttribute('value') ?? subject?.value).toBe('סטודיו מסמכים – בקשה להדגמה')
  })

  it('emits structured data that matches the visible page, with no price, rating or review', async () => {
    const document = await renderPage()
    const nodes = jsonLd(document)
    const byType = (type: string) => nodes.find((node) => node['@type'] === type)

    const service = byType('Service')
    expect(service.name).toBe('סטודיו מסמכים')
    expect(service.alternateName).toBe('Document Studio')
    expect(service.provider).toEqual({ '@id': 'https://formy.co.il/#organization' })

    const howTo = byType('HowTo')
    const visibleSteps = [...document.querySelectorAll('#howto ol > li h3')].map((node) => node.textContent!.trim())
    expect(howTo.step.map((step: { name: string }) => step.name)).toEqual(visibleSteps)

    const faq = byType('FAQPage')
    const visibleQuestions = [...document.querySelectorAll('#faq summary > span:first-child')].map((node) => node.textContent!.trim())
    expect(faq.mainEntity.map((question: { name: string }) => question.name)).toEqual(visibleQuestions)

    // The visible "updated" date is the WebPage's dateModified.
    const webPage = byType('WebPage')
    expect(document.querySelector('section[aria-labelledby="studio-hero-heading"] time')?.getAttribute('datetime')).toBe(webPage.dateModified)
    // The page shows no picture, so it claims none: the og card is og:image only.
    expect(webPage.primaryImageOfPage).toBeUndefined()
    expect(serializedHasNoSpeakable(nodes)).toBe(true)

    const serialized = JSON.stringify(nodes)
    expect(serialized).not.toMatch(/"offers"|"price"|AggregateRating|"Review"|"review"/)
  })

  it('never names or identifies the pilot prospect', async () => {
    const document = await renderPage()
    document.querySelector('#contact')?.remove()
    const text = `${document.head.innerHTML} ${document.body.textContent}`
    for (const marker of ['ביטוח לאומי', 'הביטוח הלאומי', 'בל/', 'btl']) {
      expect(text, marker).not.toContain(marker)
    }
    // Form numbers of the prospect's library (the contact section's WhatsApp
    // link carries Israel's +972 prefix, so it is left out above).
    expect(text).not.toMatch(/(?<!\d)(?:972|8003)(?!\d)/)
  })
})
