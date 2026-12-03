import { beforeAll, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, type PropType } from 'vue'
import { renderToString } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { createHead } from '@unhead/vue/server'
import SitemapPage from '../../pages/sitemap.vue'
import sitemap from '../../sitemap.js'
import {
  PRUNED_TEMPLATE_INDUSTRY_PATHS,
  PRUNED_TEMPLATE_TYPE_PATHS,
  REDIRECTED_MARKETING_PATHS,
  pathIsIndexableMarketingRoute,
} from '../../lib/seo/indexability-contract.js'

// /sitemap, the HTML sitemap (plan item #11), rendered for real: every link a
// reader or a crawler can follow from it, held against the URLs /sitemap.xml
// publishes (client/sitemap.js). Neither may list a page the other leaves out.

mockNuxtImport('useRoute', () => () => ({ path: '/sitemap', params: {}, query: {} }))
mockNuxtImport('useRuntimeConfig', () => () => ({
  app: { cdnURL: '' },
  public: { appUrl: 'https://formy.co.il', appName: 'Formy', seo: { defaultLocale: 'he_IL' } },
}))
mockNuxtImport('useHead', async () => (await import('@unhead/vue')).useHead)
mockNuxtImport('useSeoMeta', async () => (await import('@unhead/vue')).useSeoMeta)
vi.mock('~/composables/useSubdomainRedirect', () => ({
  useSubdomainRedirect: () => ({ shouldRedirect: () => false }),
}))

const LinkStub = defineComponent({
  name: 'NuxtLink',
  props: { to: { type: [String, Object] as PropType<string | { path: string }>, default: '' } },
  setup: (props, { slots }) => () => h('a', { href: typeof props.to === 'string' ? props.to : props.to.path }, slots.default?.()),
})

let body: Document
let pageLinks: string[]
let xmlPaths: string[]

beforeAll(async () => {
  const html = await renderToString(SitemapPage, { global: { stubs: { NuxtLink: LinkStub }, plugins: [createHead()] } })
  body = new DOMParser().parseFromString(html, 'text/html')
  pageLinks = [...body.querySelectorAll('section[id] li a')].map((anchor) => anchor.getAttribute('href')!)
  xmlPaths = (await sitemap.urls()).map((entry: { url: string }) => entry.url)
}, 60_000)

describe('/sitemap, the HTML sitemap', () => {
  it('links every page /sitemap.xml publishes, besides itself', () => {
    const listed = new Set(pageLinks)
    expect(xmlPaths.filter((path) => path !== '/sitemap' && !listed.has(path))).toEqual([])
  })

  it('links nothing /sitemap.xml leaves out: no pruned, redirected or noindexed page', () => {
    const published = new Set(xmlPaths)
    expect(pageLinks.filter((path) => !published.has(path))).toEqual([])
    for (const path of [...PRUNED_TEMPLATE_TYPE_PATHS, ...PRUNED_TEMPLATE_INDUSTRY_PATHS, ...REDIRECTED_MARKETING_PATHS]) {
      expect(pageLinks, path).not.toContain(path)
    }
    for (const path of pageLinks.filter((link) => !link.startsWith('/templates/'))) {
      expect(pathIsIndexableMarketingRoute(path), path).toBe(true)
    }
  })

  it('lists each page once, in one section', () => {
    expect(new Set(pageLinks).size).toBe(pageLinks.length)
  })

  it('splits the site by job, with a jump link and a count for each section', () => {
    const sections = [...body.querySelectorAll('section[id]')]
    // No "types" section: an empty section is left out, and no type hub is
    // indexable since the 2026-11-05 hub merges
    // (docs/seo/decision-log/2026-11-05-helpful-content-template-hub-merges.md).
    expect(sections.map((section) => section.id)).toEqual([
      'main', 'features', 'solutions', 'industries', 'help', 'guides', 'videos', 'blog',
      'comparisons', 'tools', 'integrations', 'developers', 'changelog', 'templates', 'company',
    ])
    const jumps = [...body.querySelectorAll('h1 ~ nav a')].map((anchor) => anchor.getAttribute('href'))
    expect(jumps).toEqual(sections.map((section) => `#${section.id}`))
    for (const section of sections) {
      const links = section.querySelectorAll('li a')
      expect(section.querySelector('h2')?.textContent, section.id).toContain(`(${links.length})`)
      for (const link of links) expect(link.textContent?.trim(), link.getAttribute('href')!).toMatch(/[\u0590-\u05FF]|^Formy/)
    }
  })

  it('keeps the hubs together, and the capabilities, the tools and the policies in sections of their own', () => {
    const linksOf = (id: string) => [...body.querySelectorAll(`section#${id} li a`)].map((anchor) => anchor.getAttribute('href'))
    expect(linksOf('main')).toEqual(expect.arrayContaining(['/', '/pricing', '/features', '/templates', '/integrations', '/help', '/guides', '/videos', '/developers', '/changelog', '/compare', '/solutions', '/tools', '/blog']))
    expect(linksOf('features').every((path) => path?.startsWith('/features/'))).toBe(true)
    expect(linksOf('tools').every((path) => path?.startsWith('/tools/'))).toBe(true)
    expect(linksOf('company')).toEqual(expect.arrayContaining(['/about', '/authors/tomer-gal', '/editorial-policy', '/accessibility-statement', '/privacy-policy']))
    expect(linksOf('comparisons')).toEqual(expect.arrayContaining(['/compare/tofsy', '/compare/zoho-forms', '/compare/pandadoc', '/compare/jotform']))
    // Switching pages: the six back in the index (INDEXED_SWITCH_PAGE_SLUGS, 26 and 28 Nov 2026) are listed, the other four stay out.
    expect(linksOf('comparisons')).toEqual(expect.arrayContaining(['/compare/docusign', '/compare/iforms', '/compare/2sign', '/compare/easydo', '/compare/isign', '/compare/typeform']))
    expect(linksOf('comparisons').filter((path) => ['/compare/microsoft-forms', '/compare/surveymonkey', '/compare/wix', '/compare/fillout'].includes(path!))).toEqual([])
  })
})
