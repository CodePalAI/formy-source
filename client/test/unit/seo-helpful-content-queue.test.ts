import { describe, expect, it } from 'vitest'
import { BLOG_POST_READ, COMPARE_PAGE_READ, blogVendorReadDates, comparisonReadDates, dueComparisons, reviewQueue, sitemapLocs, unratedPaths } from '../../scripts/seo/helpful-content-queue.mjs'
import { comparisonPages } from '../../data/seo/comparison-pages.js'
import { BLOG_VENDOR_FACTS } from '../support/blog-vendor-facts.js'

// The weekly helpful content review
// (docs/seo/audits/2026-11-helpful-content/README.md#the-weekly-review):
// which pages it rates first, and which sitemap URLs shipped without a rating.

const daysOld = (from: string, to: string) => Math.floor((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000)

const page = (path: string, extra: Record<string, unknown> = {}) => ({
  path,
  verdict: 'improve',
  status: 'open',
  ratedOn: '2026-11-04',
  doneOn: null,
  ymyl: false,
  gsc: { clicks90: 0 },
  ...extra,
})

describe('helpful content review queue', () => {
  it('re-rates shipped fixes first, then stale top and YMYL pages, then old YMYL source checks', () => {
    const pages = [
      page('/a', { gsc: { clicks90: 500 } }),
      page('/b', { status: 'done', doneOn: '2026-11-20' }),
      page('/c', { ymyl: true }),
      page('/d', { ymyl: true, verdict: 'retire', status: 'done' }),
      page('/e'),
    ]
    const ymyl = { '/c': { checkedOn: '2026-11-05' } }
    const queue = reviewQueue(pages, ymyl, { count: 10, today: '2027-02-15' })
    expect(queue.map(item => item.path)).toEqual(['/b', '/a', '/c', '/e'])
    expect(queue[0].reason).toContain('2026-11-20')
  })

  // docs/seo/content-freshness-cadence.md, "Comparison pages": the /compare hub promises that a rival fact
  // leaves the page by the 90th day after it was read unless it is read again, so the review lists each
  // comparison from day 76, two weeks ahead, outside --count, with its deadline.
  it('lists a comparison from the 76th day after its read, not on day 75, with its day-90 deadline', () => {
    const read = (readOn: string) => ({ readOn, from: COMPARE_PAGE_READ })
    const reads = { '/compare/due': read('2026-10-17'), '/compare/early': read('2026-10-18'), '/compare/fresh': read('2026-11-21') }
    expect(daysOld('2026-10-17', '2027-01-01')).toBe(76)
    expect(dueComparisons(reads, '2027-01-01')).toEqual([
      { path: '/compare/due', readOn: '2026-10-17', from: COMPARE_PAGE_READ, deadline: '2027-01-15' },
    ])
    expect(dueComparisons(reads, '2027-01-02').map(item => item.path)).toEqual(['/compare/due', '/compare/early'])
    // Never cut by the review's count: twelve comparisons read on one day are all listed.
    const twelve = Object.fromEntries(Array.from({ length: 12 }, (_, index) => [`/compare/p${index}`, read('2026-10-17')]))
    expect(dueComparisons(twelve, '2027-01-15')).toHaveLength(12)
  })

  it('dates each comparison by its full check, the oldest rival read', () => {
    const reads = comparisonReadDates([
      { slug: 'a', verifiedOnIso: '2026-10-17', rereadOnIso: '2026-11-14' },
      { slug: 'b', verifiedOnIso: '2026-11-21' },
      { slug: 'c' },
    ])
    expect(reads).toEqual({
      '/compare/a': { readOn: '2026-10-17', from: COMPARE_PAGE_READ },
      '/compare/b': { readOn: '2026-11-21', from: COMPARE_PAGE_READ },
    })
    // Every live comparison has a check date for the queue to age.
    for (const entry of comparisonPages) expect(entry.verifiedOnIso, entry.slug).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  // Lane H, H3 (the coordinator's ruling of 21 Nov 2026, 21:55, item 4): the blog posts that state another
  // product's facts join the same list, each counted from its oldest fact in the registry and naming that read,
  // so a comparison page and a blog post stay apart.
  it('dates each blog post by its oldest vendor fact and lists it beside the comparisons', () => {
    const reads = blogVendorReadDates({
      'two-reads': { facts: [{ readOn: '2026-10-17' }, { readOn: '2026-10-10' }], names: [] },
      'names-only': { facts: [], names: [{ vendor: 'X', reason: 'not-covered' }] },
    })
    expect(reads).toEqual({ '/blog/two-reads': { readOn: '2026-10-10', from: BLOG_POST_READ } })
    const both = { ...comparisonReadDates([{ slug: 'two-reads', verifiedOnIso: '2026-10-10' }]), ...reads }
    expect(dueComparisons(both, '2026-12-25')).toEqual([
      { path: '/blog/two-reads', readOn: '2026-10-10', from: BLOG_POST_READ, deadline: '2027-01-08' },
      { path: '/compare/two-reads', readOn: '2026-10-10', from: COMPARE_PAGE_READ, deadline: '2027-01-08' },
    ])
    expect(dueComparisons(both, '2026-12-24')).toEqual([])
  })

  it('ages every registered blog post from its own oldest fact, with no clock', () => {
    const reads = blogVendorReadDates(BLOG_VENDOR_FACTS)
    for (const [slug, entry] of Object.entries(BLOG_VENDOR_FACTS)) {
      const oldest = entry.facts.map(fact => fact.readOn).sort()[0]
      if (!oldest) {
        expect(reads, slug).not.toHaveProperty(`/blog/${slug}`)
        continue
      }
      expect(reads[`/blog/${slug}`], slug).toEqual({ readOn: oldest, from: BLOG_POST_READ })
      const notice = new Date(Date.parse(`${oldest}T00:00:00Z`) + 76 * 86400000).toISOString().slice(0, 10)
      expect(dueComparisons(reads, notice).map(item => item.path), slug).toContain(`/blog/${slug}`)
    }
  })

  it('stops at the requested count', () => {
    const pages = Array.from({ length: 30 }, (_, index) => page(`/p${index}`))
    expect(reviewQueue(pages, {}, { count: 10, today: '2026-11-11' })).toHaveLength(10)
  })

  it('names the lane and owner of a routed row', () => {
    const pages = [page('/routed', { owner: 'cbf96ac8', lane: 'H' }), page('/unrouted')]
    const queue = reviewQueue(pages, {}, { count: 10, today: '2026-11-21' })
    expect(queue.find(item => item.path === '/routed')).toMatchObject({ owner: 'cbf96ac8', lane: 'H' })
    expect(queue.find(item => item.path === '/unrouted')).not.toHaveProperty('lane')
  })

  it('reads sitemap locations and finds the URLs that have no record', () => {
    const xml = '<urlset><url><loc>https://formy.co.il/</loc></url><url><loc> https://formy.co.il/blog/new-post/ </loc></url>'
      + '<url><loc>https://formy.co.il/a</loc></url><url><loc>https://example.com/x</loc></url></urlset>'
    const locs = sitemapLocs(xml)
    expect(locs).toHaveLength(4)
    expect(unratedPaths(locs, [page('/'), page('/a')])).toEqual(['/blog/new-post'])
  })
})
