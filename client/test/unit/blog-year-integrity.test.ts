import { readFileSync } from 'node:fs'
import { parse } from '@vue/compiler-sfc'
import { computed, ref, type ComputedRef } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { blogPosts, getBlogPost } from '../../data/seo/blog-posts.js'
import { authorPersonJsonLd, getAuthor } from '../../data/authors.js'
import { PAGE_IMAGE_CREDIT } from '../../lib/seo/page-images.js'
import { isNoindexedMarketingPath } from '../../lib/seo/indexability-contract.js'

const source = parse(readFileSync(new URL('../../pages/blog/[slug].vue', import.meta.url), 'utf8'))
  .descriptor.scriptSetup!.content
  .replace(/^[\t ]*import\s[\s\S]*?\sfrom\s+['"][^'"]+['"];?\s*$/gm, '')

// The page's <script setup> awaits its images, so it runs as an async function.
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor

async function renderMetadata(slug: string) {
  let metadata: Record<string, unknown> = {}
  const scripts: Array<{ key: string; innerHTML: ComputedRef<string> }> = []
  const dependencies = {
    computed,
    ref,
    getBlogPost,
    getAuthor,
    authorPersonJsonLd,
    isNoindexedMarketingPath,
    definePageMeta: () => {},
    defineRouteRules: () => {},
    useJourneyAnalytics: () => ({ record: vi.fn() }),
    useJourneyCta: () => {},
    useRoute: () => ({ params: { slug } }),
    useRuntimeConfig: () => ({ public: { appUrl: 'https://formy.co.il', appName: 'Formy' } }),
    usePublicAssetUrl: () => (path: string) => path,
    useOpnSeoMeta: (value: Record<string, unknown>) => { metadata = value },
    useHead: (value: { script: typeof scripts }) => { scripts.push(...value.script) },
    createError: ({ message, statusMessage }: { message?: string; statusMessage?: string }) => new Error(message ?? statusMessage),
    usePageImages: async () => computed(() => null),
    PAGE_IMAGE_CREDIT,
  }
  await new AsyncFunction(...Object.keys(dependencies), source)(...Object.values(dependencies))
  return {
    metadata,
    article: JSON.parse(scripts.find(script => script.key === 'blog-post-jsonld')!.innerHTML.value),
  }
}

afterEach(() => vi.restoreAllMocks())

describe('authored blog years survive calendar changes', () => {
  it.each([2026, 2027, 2031])('keeps every blog title, heading and publication date truthful in %s', async (year) => {
    vi.spyOn(Date.prototype, 'getFullYear').mockReturnValue(year)
    for (const post of blogPosts) {
      const rendered = await renderMetadata(post.slug)
      expect(rendered.metadata.title, post.slug).toBe(post.metaTitle)
      expect(rendered.metadata.ogTitle, post.slug).toBe(post.metaTitle)
      expect(rendered.metadata.twitterTitle, post.slug).toBe(post.metaTitle)
      expect(rendered.metadata.description, post.slug).toBe(post.metaDescription)
      expect(rendered.article).toMatchObject({
        headline: post.title,
        datePublished: post.publishedAt,
        dateModified: post.updatedAt || post.publishedAt,
      })
    }
  })
})
