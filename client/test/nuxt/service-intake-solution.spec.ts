import { describe, expect, it, vi } from 'vitest'
import { defineComponent, h, type PropType } from 'vue'
import { renderToString } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { createHead, renderSSRHead } from '@unhead/vue/server'
import SolutionPage from '../../pages/solutions/[slug].vue'
import { getSolutionPage } from '../../data/seo/solution-pages.js'

const route = vi.hoisted(() => ({
  path: '/solutions/customer-service-forms',
  params: { slug: 'customer-service-forms' },
}))

mockNuxtImport('useRuntimeConfig', () => () => ({
  public: { appUrl: 'https://formy.co.il', appName: 'Formy', seo: { defaultLocale: 'he_IL' } },
}))
mockNuxtImport('useRoute', () => () => route)
mockNuxtImport('useHead', async () => (await import('@unhead/vue')).useHead)
mockNuxtImport('useSeoMeta', async () => (await import('@unhead/vue')).useSeoMeta)
vi.mock('~/composables/useSubdomainRedirect', () => ({
  useSubdomainRedirect: () => ({ shouldRedirect: () => false }),
}))

type LinkTarget = string | {
  name?: string
  path?: string
  query?: Record<string, string>
  state?: Record<string, string>
}

const LinkStub = defineComponent({
  name: 'NuxtLink',
  props: { to: { type: [String, Object] as PropType<LinkTarget>, default: '' } },
  setup: (props, { slots }) => () => {
    const target = props.to
    const path = typeof target === 'string' ? target : target.path || `/${target.name || ''}`
    const query = typeof target === 'object' && target.query ? `?${new URLSearchParams(target.query)}` : ''
    return h('a', {
      href: path + query,
      'data-history-ref': typeof target === 'object' ? target.state?.ref : undefined,
    }, slots.default?.())
  },
})

async function renderPage(slug: string) {
  route.path = `/solutions/${slug}`
  route.params.slug = slug
  const head = createHead()
  const html = await renderToString(SolutionPage, {
    global: { stubs: { NuxtLink: LinkStub }, plugins: [head] },
  })
  const { headTags } = await renderSSRHead(head)
  return {
    body: new DOMParser().parseFromString(html, 'text/html'),
    metadata: new DOMParser().parseFromString(`<html><head>${headTags}</head><body></body></html>`, 'text/html'),
  }
}

describe('existing business and service solution SSR', () => {
  it.each(['digital-forms', 'online-form-builder', 'customer-service-forms'])(
    'preserves indexable metadata, RTL and visible FAQ parity for %s',
    async (slug) => {
      const { body, metadata } = await renderPage(slug)
      const page = getSolutionPage(slug)
      const meta = (name: string) => metadata.querySelector(`meta[name="${name}"], meta[property="${name}"]`)?.getAttribute('content')
      expect(body.querySelector('[dir="rtl"]')).not.toBeNull()
      expect(body.querySelectorAll('h1')).toHaveLength(1)
      expect(body.querySelector('h1')?.textContent?.trim()).toBe(page.title)
      expect(metadata.title).toBe(page.metaTitle)
      expect(meta('description')).toBe(page.metaDescription)
      expect(meta('og:title')).toBe(page.metaTitle)
      expect(meta('og:description')).toBe(page.metaDescription)
      expect(meta('robots') || '').not.toMatch(/noindex|none/)
      expect(metadata.querySelectorAll('link[rel="canonical"]')).toHaveLength(1)
      expect(metadata.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(`https://formy.co.il/solutions/${slug}`)
      const schemas = [...metadata.querySelectorAll('script[type="application/ld+json"]')]
        .map(script => JSON.parse(script.textContent || '{}'))
      expect(schemas.find(schema => schema['@type'] === 'WebPage')?.headline).toBe(page.title)
      expect(schemas.find(schema => schema['@type'] === 'FAQPage')?.mainEntity).toEqual(page.faqs.map(faq => ({
        '@type': 'Question', name: faq.question, acceptedAnswer: { '@type': 'Answer', text: faq.answer },
      })))
      for (const faq of page.faqs) {
        expect(body.body.textContent).toContain(faq.question)
        expect(body.body.textContent).toContain(faq.answer)
      }
      expect(body.querySelector(`a[href="/templates"][data-history-ref="solution_${slug}"]`)).not.toBeNull()
    },
  )

  it('renders both service exits to an adaptation preview without a signup-first link', async () => {
    const { body } = await renderPage('customer-service-forms')
    const page = getSolutionPage('customer-service-forms')
    const sections = body.querySelectorAll('section')
    for (const section of [sections[0], sections[sections.length - 1]]) {
      expect(section.querySelector(`a[href="${page.primaryCtaTo}"]`)?.textContent?.trim()).toBe(page.primaryCta)
      expect(section.querySelector('a[href^="/register"]')).toBeNull()
    }
    expect(body.body.textContent).toContain(page.bottomDescription)
    expect(body.body.textContent).toContain('לא טופס תלונה מוכן')
    expect(body.body.textContent).toContain('אין צורך בחתימה')
    expect(body.body.textContent).toContain('העלאת קבצים במסלול Lite ומעלה')
    for (const link of page.templateLinks) {
      const matches = [...body.querySelectorAll(`a[href="${link.to}"]`)]
      expect(matches.some(anchor => anchor.textContent?.trim() === link.label), link.to).toBe(true)
    }
    expect(body.querySelector('table')?.parentElement?.classList.contains('overflow-x-auto')).toBe(true)
  })

  it.each(['digital-forms', 'online-form-builder'])(
    'keeps %s registration refs and exposes the contextual service guide as an ordinary anchor',
    async (slug) => {
      const { body } = await renderPage(slug)
      const page = getSolutionPage(slug)
      const sections = body.querySelectorAll('section')
      expect(sections[0].querySelector(`a[href="/register?ref=solution_${slug}"]`)?.textContent?.trim()).toBe(page.primaryCta)
      expect(sections[sections.length - 1].querySelector(`a[href="/register?ref=solution_${slug}_bottom"]`)?.textContent?.trim()).toBe(page.primaryCta)
      const serviceLinks = [...body.querySelectorAll('a[href="/solutions/customer-service-forms"]')]
      expect(serviceLinks.some(anchor => anchor.textContent?.trim() === 'קליטת פניות שירות — בחירת טופס והמשך טיפול')).toBe(true)
    },
  )
})
