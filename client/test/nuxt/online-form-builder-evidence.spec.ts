import { describe, expect, it, vi } from 'vitest'
import { defineComponent, h, type PropType } from 'vue'
import { renderToString } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { createHead, renderSSRHead } from '@unhead/vue/server'
import SolutionPage from '../../pages/solutions/[slug].vue'
import { getSolutionPage } from '../../data/seo/solution-pages.js'

mockNuxtImport('useRuntimeConfig', () => () => ({
  public: { appUrl: 'https://formy.co.il', appName: 'Formy', seo: { defaultLocale: 'he_IL' } },
}))
mockNuxtImport('useRoute', () => () => ({
  path: '/solutions/online-form-builder',
  params: { slug: 'online-form-builder' },
}))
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

async function renderPage() {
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

describe('online form builder evidence SSR', () => {
  it('renders four setup milestones without a chart, empty chart section or historical uplift proof', async () => {
    const { body } = await renderPage()
    const page = getSolutionPage('online-form-builder')
    const statsSection = body.querySelectorAll('section')[1]
    for (const stat of page.stats) {
      expect(statsSection.textContent).toContain(stat.value)
      expect(statsSection.textContent).toContain(stat.label)
    }
    expect(statsSection.textContent).toContain(page.statsNote)
    expect(body.querySelector('[role="img"]')).toBeNull()
    expect(body.querySelector('[style*="width:"]')).toBeNull()
    expect(body.body.textContent).not.toMatch(/\d+(?:\.\d+)?%/)
    expect(body.body.textContent).not.toMatch(/HubSpot|Chili Piper|The Manifest|QuickSprout|CXL|Formsort/)
    expect(body.body.textContent).not.toContain('אילו יכולות מעלות את שיעור השלמת הטופס')
    expect(statsSection.nextElementSibling?.textContent).toContain(page.sections[0].title)
  })

  it('preserves one RTL H1, indexable metadata and canonical with the corrected description', async () => {
    const { body, metadata } = await renderPage()
    const page = getSolutionPage('online-form-builder')
    const meta = (name: string) => metadata.querySelector(`meta[name="${name}"], meta[property="${name}"]`)?.getAttribute('content')
    expect(body.querySelector('[dir="rtl"]')).not.toBeNull()
    expect(body.querySelectorAll('h1')).toHaveLength(1)
    expect(body.querySelector('h1')?.textContent?.trim()).toBe(page.title)
    expect(metadata.title).toBe(page.metaTitle)
    expect(meta('description')).toBe(page.metaDescription)
    expect(meta('og:title')).toBe(page.metaTitle)
    expect(meta('og:description')).toBe(page.metaDescription)
    expect(meta('description')).not.toContain('שממיר')
    expect(meta('robots') || '').not.toMatch(/noindex|none/)
    expect(metadata.querySelectorAll('link[rel="canonical"]')).toHaveLength(1)
    expect(metadata.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe('https://formy.co.il/solutions/online-form-builder')
  })

  it('keeps visible FAQ and actual Unhead schema in sync without research-as-uplift claims', async () => {
    const { body, metadata } = await renderPage()
    const page = getSolutionPage('online-form-builder')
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
    expect(body.body.textContent).toContain('אין יכולת שמבטיחה שיפור בהמרה')
    expect(body.body.textContent).toContain('מספר פניות אינו שיעור המרה')
    expect(JSON.stringify(schemas)).not.toContain('לפי מחקרי המרה')
    expect(JSON.stringify(schemas)).not.toMatch(/\d+(?:\.\d+)?%/)
  })

  it('preserves both registration refs, the gallery ref and crawlable contextual links', async () => {
    const { body } = await renderPage()
    const page = getSolutionPage('online-form-builder')
    const sections = body.querySelectorAll('section')
    expect(sections[0].querySelector('a[href="/register?ref=solution_online-form-builder"]')?.textContent?.trim()).toBe(page.primaryCta)
    expect(sections[sections.length - 1].querySelector('a[href="/register?ref=solution_online-form-builder_bottom"]')?.textContent?.trim()).toBe(page.primaryCta)
    expect(body.querySelector('a[href="/templates"][data-history-ref="solution_online-form-builder"]')).not.toBeNull()
    for (const link of [...page.guideLinks, ...page.templateLinks, ...page.relatedFeatureLinks]) {
      const matches = [...body.querySelectorAll(`a[href="${link.to}"]`)]
      expect(matches.some(anchor => anchor.textContent?.trim() === link.label), link.to).toBe(true)
    }
    expect(body.querySelector('table')?.parentElement?.classList.contains('overflow-x-auto')).toBe(true)
  })

  it('shows its hero capture at the file\'s size as the prioritised LCP image, and names the URL it loads as primaryImageOfPage', async () => {
    const { body, metadata } = await renderPage()
    const page = getSolutionPage('online-form-builder')
    const hero = body.querySelector('section picture > img')!
    const src = hero.getAttribute('src')!
    expect(src.endsWith(page.heroImage), src).toBe(true)
    expect(hero.getAttribute('alt')).toBe(page.heroAlt)
    expect(hero.getAttribute('width')).toBe(String(page.heroImageWidth))
    expect(hero.getAttribute('height')).toBe(String(page.heroImageHeight))
    expect(hero.getAttribute('loading')).toBe('eager')
    expect(hero.getAttribute('fetchpriority')).toBe('high')
    expect(body.querySelectorAll('[fetchpriority="high"]')).toHaveLength(1)
    const schemas = [...metadata.querySelectorAll('script[type="application/ld+json"]')]
      .map(script => JSON.parse(script.textContent || '{}'))
    expect(schemas.find(schema => schema['@type'] === 'WebPage')?.primaryImageOfPage).toEqual({
      '@type': 'ImageObject',
      url: /^https?:\/\//.test(src) ? src : `https://formy.co.il${src}`,
      width: page.heroImageWidth,
      height: page.heroImageHeight,
      caption: page.heroAlt,
    })
  })
})
