import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, type PropType } from 'vue'
import { renderToString } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { createHead, renderSSRHead } from '@unhead/vue/server'
import SolutionPage from '../../pages/solutions/[slug].vue'
import { getSolutionPage, solutionPages } from '../../data/seo/solution-pages.js'

const pageRoute = vi.hoisted(() => ({
  path: '/solutions/lead-generation-forms',
  params: { slug: 'lead-generation-forms' },
}))

mockNuxtImport('useRuntimeConfig', () => () => ({
  public: { appUrl: 'https://formy.co.il', appName: 'Formy', seo: { defaultLocale: 'he_IL' } },
}))
mockNuxtImport('useRoute', () => () => pageRoute)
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
    return h('a', { href: path + query }, slots.default?.())
  },
})

const fallbackDescription = 'בחרו תבנית או פתחו עורך ריק, התאימו את השדות ובדקו את חוויית המילוי לפני פרסום ושיתוף הקישור.'

async function renderPage(slug = 'lead-generation-forms') {
  pageRoute.path = `/solutions/${slug}`
  pageRoute.params.slug = slug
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

beforeEach(() => {
  pageRoute.path = '/solutions/lead-generation-forms'
  pageRoute.params.slug = 'lead-generation-forms'
})

describe('lead solution SSR and shared opt-in CTA contract', () => {
  it('renders both primary exits to the existing preview and an unsigned bottom description', async () => {
    const { body } = await renderPage()
    const page = getSolutionPage('lead-generation-forms')
    const sections = body.querySelectorAll('section')
    const hero = sections[0]
    const bottom = sections[sections.length - 1]

    expect(body.querySelector('[dir="rtl"]')).not.toBeNull()
    expect(body.querySelectorAll('h1')).toHaveLength(1)
    expect(body.querySelector('h1')?.textContent?.trim()).toBe(page.title)
    for (const section of [hero, bottom]) {
      expect(section.querySelector(`a[href="${page.primaryCtaTo}"]`)?.textContent?.trim()).toBe(page.primaryCta)
      expect(section.querySelector('a[href^="/register"]')).toBeNull()
    }
    expect(hero.querySelector('a[href="/templates"]')).not.toBeNull()
    expect(bottom.textContent).toContain(page.bottomDescription)
    expect(bottom.textContent).not.toContain('הוסיפו שדות וחתימה דיגיטלית')
    expect(body.body.textContent).toContain('לא הדגמת CRM מחוברת')
  })

  it('keeps metadata, canonical and FAQ schema aligned with visible guidance', async () => {
    const { body, metadata } = await renderPage()
    const page = getSolutionPage('lead-generation-forms')
    const meta = (name: string) => metadata.querySelector(`meta[name="${name}"], meta[property="${name}"]`)?.getAttribute('content')
    expect(metadata.title).toBe(page.metaTitle)
    expect(meta('description')).toBe(page.metaDescription)
    expect(meta('og:title')).toBe(metadata.title)
    expect(meta('og:description')).toBe(meta('description'))
    expect(meta('robots') || '').not.toMatch(/noindex|none/)
    expect(metadata.querySelectorAll('link[rel="canonical"]')).toHaveLength(1)
    expect(metadata.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe('https://formy.co.il/solutions/lead-generation-forms')
    const schemas = [...metadata.querySelectorAll('script[type="application/ld+json"]')].map(script => JSON.parse(script.textContent || '{}'))
    expect(schemas.find(schema => schema['@type'] === 'WebPage')?.headline).toBe(page.title)
    const faq = schemas.find(schema => schema['@type'] === 'FAQPage')
    expect(faq.mainEntity).toEqual(page.faqs.map(item => ({
      '@type': 'Question', name: item.question, acceptedAnswer: { '@type': 'Answer', text: item.answer },
    })))
    for (const item of page.faqs) {
      expect(body.body.textContent).toContain(item.question)
      expect(body.body.textContent).toContain(item.answer)
    }
  })

  it.each(solutionPages.filter(page => !page.primaryCtaTo).map(page => page.slug))(
    'preserves default top and bottom refs and neutral fallback for %s',
    async (slug) => {
      const { body } = await renderPage(slug)
      const page = getSolutionPage(slug)
      const sections = body.querySelectorAll('section')
      expect(sections[0].querySelector(`a[href="/register?ref=solution_${slug}"]`)?.textContent?.trim()).toBe(page.primaryCta)
      const bottom = sections[sections.length - 1]
      expect(bottom.querySelector(`a[href="/register?ref=solution_${slug}_bottom"]`)?.textContent?.trim()).toBe(page.primaryCta)
      expect(bottom.textContent).toContain(page.bottomDescription || fallbackDescription)
      expect(bottom.textContent).not.toContain('הוסיפו שדות וחתימה דיגיטלית')
      expect(bottom.textContent).not.toContain('בתוך דקות')
    },
  )
})
