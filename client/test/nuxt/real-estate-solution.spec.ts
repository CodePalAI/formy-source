import { describe, expect, it, vi } from 'vitest'
import { defineComponent, h, type PropType } from 'vue'
import { renderToString } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { createHead } from '@unhead/vue/server'
import SolutionPage from '../../pages/solutions/[slug].vue'
import { getYmylPage } from '../../data/seo/ymyl-sources.js'

const pageRoute = vi.hoisted(() => ({
  path: '/solutions/real-estate-forms',
  params: { slug: 'real-estate-forms' },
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

type LinkTarget = string | { name?: string, path?: string, query?: Record<string, string> }

const LinkStub = defineComponent({
  name: 'NuxtLink',
  props: { to: { type: [String, Object] as PropType<LinkTarget>, default: '' } },
  setup: (props, { slots }) => () => {
    const target = props.to
    const path = typeof target === 'string' ? target : target.path || `/${target.name || ''}`
    return h('a', { href: path }, slots.default?.())
  },
})

async function renderBody(slug: string) {
  pageRoute.path = `/solutions/${slug}`
  pageRoute.params.slug = slug
  const html = await renderToString(SolutionPage, {
    global: { stubs: { NuxtLink: LinkStub }, plugins: [createHead()] },
  })
  return new DOMParser().parseFromString(html, 'text/html')
}

const sourceHeadings = (body: Document) => [...body.querySelectorAll('article h3')]
  .filter(heading => heading.textContent?.trim() === 'מקורות רשמיים')

describe('official sources on a solution page', () => {
  it('links every registry source of the brokerage page from the section it backs', async () => {
    const body = await renderBody('real-estate-forms')
    expect(sourceHeadings(body)).toHaveLength(2)
    const links = [...body.querySelectorAll('article a[target="_blank"]')]
    const registry = getYmylPage('/solutions/real-estate-forms')
    expect(registry?.status).toBe('checked')
    expect(links.map(link => link.getAttribute('href')).sort())
      .toEqual(registry?.sources.map((source: { url: string }) => source.url).sort())
    for (const link of links) {
      expect(link.getAttribute('rel')).toBe('noopener noreferrer')
      expect(link.querySelector('.sr-only')?.textContent).toBe(' (נפתח בכרטיסייה חדשה)')
    }
  })

  it('renders no sources block on a page whose sections cite none', async () => {
    const body = await renderBody('lead-generation-forms')
    expect(sourceHeadings(body)).toHaveLength(0)
    expect(body.querySelectorAll('article a[target="_blank"]')).toHaveLength(0)
  })
})
