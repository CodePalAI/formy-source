import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import { blogPosts } from '../../data/seo/blog-posts.js'
import { pathIsIndexableMarketingRoute } from '../../lib/seo/indexability-contract.js'
import { linkResolves } from '../../scripts/seo/internal-link-audit.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))

/**
 * GEN-INTERNALLINK. Blog guides carry one contextual link to the commercial page that owns
 * their buying intent, rendered within the first two screens rather than in the related-links
 * module at the foot of the page.
 *
 * The audit in docs/seo/blog-intent-audit-2026-08.md established that 47% of blog impressions
 * come from searchers who cannot become customers - firearms licence applicants, unemployment
 * claimants, students and employees looking up a government form. Pointing those readers at a
 * commercial page converts nobody and makes the guide look like an advert, so the callout is
 * deliberately withheld from them and this test keeps it that way.
 */
const NON_BUYER_POSTS = [
  'tuition-tax-credit-guide',
  'how-to-fill-form-101',
  'how-to-create-form-101-online',
]

const resolvesToAPage = (to: string) => {
  const commercialRoute = to === '/compare' || to === '/pricing'
    || ['/solutions/', '/compare/', '/features/', '/templates/'].some(prefix => to.startsWith(prefix))
  return commercialRoute && pathIsIndexableMarketingRoute(to) && linkResolves(to)
}

describe('blog commercial callout', () => {
  const withCallout = blogPosts.filter((post) => post.commercialCallout)

  it('points every callout at a page that actually exists', () => {
    expect(withCallout.length).toBeGreaterThanOrEqual(15)

    for (const post of withCallout) {
      const { to } = post.commercialCallout
      expect(resolvesToAPage(to), `${post.slug} -> ${to} must resolve to a real page`).toBe(true)
    }
  })

  it('resolves a catalog-known public template without accepting unknown or private destinations', () => {
    expect(resolvesToAPage('/templates/price-quote-form-template')).toBe(true)
    // A noindexed skeleton (since 2026-11-26) is no destination for a callout.
    expect(resolvesToAPage('/templates/client-inquiry-service-request-form-template')).toBe(false)
    for (const path of [
      '/templates/not-a-real-template',
      '/templates/my-templates',
      '/templates/industries',
      '/compare/not-a-real-comparison',
      '/solutions/not-a-real-solution',
      'https://example.com',
    ]) {
      expect(resolvesToAPage(path), path).toBe(false)
    }
  })

  it('never sends a guide to itself or to another blog post', () => {
    for (const post of withCallout) {
      expect(post.commercialCallout.to.startsWith('/blog')).toBe(false)
      expect(post.commercialCallout.to).not.toBe(`/blog/${post.slug}`)
    }
  })

  it('withholds the callout from posts whose searcher cannot become a customer', () => {
    for (const slug of NON_BUYER_POSTS) {
      const post = blogPosts.find((entry) => entry.slug === slug)
      if (!post) continue
      expect(post.commercialCallout, `${slug} must not carry a commercial callout`).toBeUndefined()
    }
  })

  it('writes Hebrew copy and a distinct pitch per callout', () => {
    const titles = new Set<string>()
    const texts = new Set<string>()

    for (const post of withCallout) {
      const { title, text, cta } = post.commercialCallout

      for (const [field, value] of Object.entries({ title, text, cta })) {
        expect(/[\u0590-\u05FF]/.test(String(value)), `${post.slug} ${field} must be Hebrew`).toBe(true)
      }

      expect(text.length).toBeGreaterThan(80)
      titles.add(title)
      texts.add(text)
    }

    // Duplicated copy across guides would be near-duplicate content on high-traffic pages.
    expect(titles.size).toBe(withCallout.length)
    expect(texts.size).toBe(withCallout.length)
  })

  it('renders the callout server-side so crawlers see the link', () => {
    const template = readFileSync(`${root}pages/blog/[slug].vue`, 'utf8')

    expect(template).toContain('post.commercialCallout')
    // Must not be hidden behind ClientOnly - the whole point is a crawlable internal link.
    const block = template.slice(template.indexOf('post.commercialCallout'))
    expect(block.slice(0, 600)).not.toContain('ClientOnly')
  })
})
