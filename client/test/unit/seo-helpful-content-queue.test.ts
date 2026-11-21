import { describe, expect, it } from 'vitest'
import { reviewQueue, sitemapLocs, unratedPaths } from '../../scripts/seo/helpful-content-queue.mjs'

// The weekly helpful content review
// (docs/seo/audits/2026-11-helpful-content/README.md#the-weekly-review):
// which pages it rates first, and which sitemap URLs shipped without a rating.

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
