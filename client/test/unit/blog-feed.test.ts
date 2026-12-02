import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import { BLOG_FEED_PATH, blogFeedPosts, blogUpdatedAt, buildBlogFeed } from '~/lib/blog-feed.js'
import { blogPosts } from '~/data/seo/blog-posts.js'
import { pathIsInSitemapExclude } from '~/lib/seo/indexability-contract.js'

const clientRoot = resolve(__dirname, '../..')
const read = (path: string) => readFileSync(resolve(clientRoot, path), 'utf8')
const ORIGIN = 'https://formy.co.il'

describe('blog RSS feed', () => {
  const { xml, lastModified } = buildBlogFeed({ origin: ORIGIN })
  const items = xml.split('<item>').slice(1)

  it('lists every post the sitemap lists, newest first', () => {
    const listed = blogPosts.filter((post) => !pathIsInSitemapExclude(`/blog/${post.slug}`))
    expect(items).toHaveLength(listed.length)
    expect(items.length).toBeGreaterThan(10)
    const dates = blogFeedPosts().map((post) => post.publishedAt)
    expect(dates).toEqual([...dates].sort().reverse())
  })

  it('gives each item the page URL, its publication day, the author and the summary', () => {
    const [first] = blogFeedPosts()
    expect(items[0]).toContain(`<link>${ORIGIN}/blog/${first.slug}</link>`)
    expect(items[0]).toContain(`<guid isPermaLink="true">${ORIGIN}/blog/${first.slug}</guid>`)
    expect(items[0]).toMatch(/<pubDate>\w{3}, \d{2} \w{3} \d{4} 00:00:00 \+0[23]00<\/pubDate>/)
    expect(items[0]).toContain('<dc:creator>תומר גל</dc:creator>')
    for (const item of items) expect(item).toMatch(/<description>[^<]{40,}<\/description>/)
  })

  it('names itself and dates the channel by the newest post', () => {
    expect(xml).toContain(`<atom:link href="${ORIGIN}${BLOG_FEED_PATH}" rel="self" type="application/rss+xml"/>`)
    expect(xml).toContain('<language>he</language>')
    expect(lastModified?.slice(0, 10)).toBe(blogUpdatedAt())
  })

  it('serves the feed outside the page cache, with its own caching headers and a HEAD handler', () => {
    expect(read('nuxt.config.ts')).toContain("'/blog/feed.xml': {swr: false, cache: false}")
    const route = read('server/routes/blog/feed.xml.get.js')
    expect(route).toContain("setHeader(event, 'Content-Type', 'application/rss+xml; charset=utf-8')")
    expect(route).toContain("setHeader(event, 'X-Robots-Tag', 'noindex, follow')")
    expect(route).toContain('handleCacheHeaders(event, { etag, maxAge: 3600')
    expect(read('server/routes/blog/feed.xml.head.js')).toContain("export { default } from './feed.xml.get.js'")
  })

  it('is announced by the blog pages', () => {
    for (const page of ['pages/blog/index.vue', 'pages/blog/[slug].vue']) {
      expect(read(page), page).toMatch(/rel: 'alternate', type: 'application\/rss\+xml'.*BLOG_FEED_PATH/)
    }
  })
})
