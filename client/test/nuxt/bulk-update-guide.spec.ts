import { describe, expect, it, vi } from 'vitest'
import { defineComponent, h, type PropType } from 'vue'
import { renderToString } from '@vue/test-utils'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { createHead, renderSSRHead } from '@unhead/vue/server'
import BlogPage from '../../pages/blog/[slug].vue'
import { getBlogPost } from '../../data/seo/blog-posts.js'

mockNuxtImport('useRoute', () => () => ({
  path: '/blog/bulk-update-pdf-word-forms',
  params: { slug: 'bulk-update-pdf-word-forms' },
}))
mockNuxtImport('useRuntimeConfig', () => () => ({
  public: { appUrl: 'https://formy.co.il', appName: 'Formy', seo: { defaultLocale: 'he_IL' } },
}))
mockNuxtImport('useHead', async () => (await import('@unhead/vue')).useHead)
mockNuxtImport('useSeoMeta', async () => (await import('@unhead/vue')).useSeoMeta)
vi.mock('~/composables/useSubdomainRedirect', () => ({
  useSubdomainRedirect: () => ({ shouldRedirect: () => false }),
}))

type LinkTarget = string | { name?: string, path?: string }
const LinkStub = defineComponent({
  props: { to: { type: [String, Object] as PropType<LinkTarget>, default: '' } },
  setup: (props, { slots }) => () => {
    const target = props.to
    const href = typeof target === 'string' ? target : target.path || `/${target.name || ''}`
    return h('a', { href }, slots.default?.())
  },
})

const post = getBlogPost('bulk-update-pdf-word-forms')!

async function renderGuide() {
  const head = createHead()
  const html = await renderToString(BlogPage, { global: { stubs: { NuxtLink: LinkStub }, plugins: [head] } })
  const { headTags } = await renderSSRHead(head)
  return new DOMParser().parseFromString(`<html><head>${headTags}</head><body>${html}</body></html>`, 'text/html')
}

const jsonLd = (document: Document) => [...document.querySelectorAll('script[type="application/ld+json"]')]
  .map((script) => JSON.parse(script.textContent || '{}'))

describe('guide: changing a name, phone or logo across hundreds of printable forms', () => {
  it('names Tomer Gal as the author, visibly and as the BlogPosting Person', async () => {
    const document = await renderGuide()
    expect(post.author).toBe('tomer-gal')
    expect(document.querySelectorAll('h1')).toHaveLength(1)
    expect(document.querySelector('article header')?.textContent).toContain('תומר גל')
    const article = jsonLd(document).find((node) => node['@type'] === 'BlogPosting')
    expect(article.author['@type']).toBe('Person')
    expect(article.author.name).toBe('תומר גל')
    expect(JSON.stringify(jsonLd(document))).not.toMatch(/AggregateRating|"Review"/)
  })

  it('mirrors the visible FAQ and steps in its structured data', async () => {
    const nodes = jsonLd(await renderGuide())
    const faq = nodes.find((node) => node['@type'] === 'FAQPage')
    const howTo = nodes.find((node) => node['@type'] === 'HowTo')
    expect(faq.mainEntity.map((question: { name: string }) => question.name)).toEqual(post.faqs.map((item: { question: string }) => item.question))
    expect(howTo.step).toHaveLength(post.howTo.steps.length)
  })

  it('links to the owner page in the body and cites dated primary sources', async () => {
    const document = await renderGuide()
    expect(document.querySelector('main, article')?.querySelector('a[href="/features/document-studio"]')).not.toBeNull()
    for (const source of post.officialSources) expect(source.claimScope).toContain('16 באוקטובר 2026')
  })

  it('never names or identifies the pilot prospect', async () => {
    const document = await renderGuide()
    const text = `${document.head.innerHTML} ${document.body.textContent}`
    for (const marker of ['ביטוח לאומי', 'הביטוח הלאומי', 'בל/', 'btl']) expect(text, marker).not.toContain(marker)
    expect(document.body.textContent).not.toMatch(/(?<!\d)(?:972|8003)(?!\d)/)
  })
})
