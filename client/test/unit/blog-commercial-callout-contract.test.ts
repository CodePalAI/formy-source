import { describe, expect, it } from 'vitest'

import { blogPosts } from '../../data/seo/blog-posts.js'
import { solutionPages } from '../../data/seo/solution-pages.js'

/**
 * Why this file exists
 * --------------------
 * GEN-FRESHNESS (2026-08-15) measured, for every keyword declared in
 * data/seo/keyword-map.json, whether the declared canonical target is the page
 * Google actually ranks best. 151 of the 380 measurable keywords (39.7%) drift:
 * the winner is another Formy URL, and it is overwhelmingly a /blog guide
 * outranking the commercial page it is supposed to feed.
 *
 * That is not something a rewrite fixes quickly — the blog genuinely answers the
 * query better. The leverage is to make sure the guide that *does* win hands the
 * reader to a commercial page. At the time of the audit 45 of 60 posts had no
 * commercialCallout at all, covering 12,572 impressions (35% of all site
 * impressions in the trailing 28 days).
 *
 * These tests do not assert traffic. They assert the structural invariants that
 * make the handoff possible, so the pattern cannot silently rot:
 *   1. every callout is fully populated (a half-written callout renders a broken
 *      card in pages/blog/[slug].vue, which only checks `v-if="post.commercialCallout"`),
 *   2. every callout points at a real commercial destination that exists,
 *   3. a callout never sends a blog reader to another blog post,
 *   4. the posts that were deliberately wired keep their callout.
 */

// '/compare' and '/features' are valid on their own — they are real hub pages
// (pages/compare/index.vue, pages/features/index.vue), so match them without a
// trailing slash as well as their children.
const COMMERCIAL_PREFIXES = ['/solutions/', '/features', '/compare', '/templates/', '/tools/', '/pricing']

// Posts wired to a commercial next step. Ordered as: pre-existing (15) then the
// GEN-FRESHNESS batch (10), which was prioritised by real GSC impressions and
// then filtered through docs/seo/blog-intent-audit-2026-08.md.
//
// That audit is the authority on *which* posts may carry a callout. Four posts
// this batch originally touched — firearms-license-form,
// unemployment-benefits-form-guide, tuition-tax-credit-guide (retired in
// November 2026) and how-to-fill-form-101 (merged into /templates/form-101 in
// November 2026) — are bucket "c / junk / non-buyer": a licence applicant,
// a benefits claimant, a student and an employee filling their own tax card
// cannot become customers, so the callout is deliberately withheld and
// seo-blog-commercial-callout.test.ts enforces that. Do not add them here.
//
// The gov-form-lookup posts below are allowed because the audit explicitly
// prescribes "add an accountant/employer next step" for them, and
// free-digital-signature because it prescribes "re-point the CTA at the
// business case".
//
// digital-stamp-guide left the list on 2026-11-05: its helpful content verdict
// puts the stamp generator right under a two-line answer and replaces the
// service-request upsell with a link to /blog/how-to-sign-a-pdf, and a callout
// renders above the generator and can't point into the blog
// (docs/seo/decision-log/2026-11-05-helpful-content-signature-cluster.md).
const POSTS_REQUIRING_CALLOUT = [
  'health-declaration-form',
  'google-forms-rtl-guide',
  'how-to-sign-a-pdf',
  'digital-signature-business-use-cases',
  'mobile-digital-signature',
  'digital-signature-complete-guide',
  'digital-signature-for-lawyers',
  'how-to-sign-in-word',
  'digital-signature-software-comparison',
  'rental-agreement-guide',
  'how-to-create-a-form',
  'rental-guarantor-guide',
  // GEN-FRESHNESS batch
  'free-digital-signature',
  'form-119-explained',
  'form-116-explained',
  'form-106-explained',
  'form-1514-explained',
  'form-100-explained',
  'form-101-explained',
  'form-501-explained',
  'rsvp-form-guide',
]

const bySlug = new Map(blogPosts.map(post => [post.slug, post]))
const solutionRoutes = new Set(solutionPages.map(page => `/solutions/${page.slug}`))
const postsWithCallout = blogPosts.filter(post => post.commercialCallout)

describe('blog commercial callout contract', () => {
  it('names only posts that exist', () => {
    const unknown = POSTS_REQUIRING_CALLOUT.filter(slug => !bySlug.has(slug))
    expect(unknown).toEqual([])
  })

  it('keeps a commercial callout on every deliberately wired post', () => {
    const missing = POSTS_REQUIRING_CALLOUT.filter(slug => !bySlug.get(slug)?.commercialCallout)
    expect(missing).toEqual([])
  })

  describe.each(postsWithCallout.map(post => [post.slug, post] as const))('%s', (slug, post) => {
    const callout = post.commercialCallout

    it('populates every field the card renders', () => {
      for (const field of ['to', 'icon', 'title', 'text', 'cta'] as const) {
        expect(typeof callout[field], `${slug}.commercialCallout.${field}`).toBe('string')
        expect(callout[field].trim().length, `${slug}.commercialCallout.${field} is empty`).toBeGreaterThan(0)
      }
    })

    it('points at a commercial destination, never another blog post', () => {
      expect(callout.to.startsWith('/blog/'), `${slug} sends readers back into the blog`).toBe(false)
      const isCommercial = COMMERCIAL_PREFIXES.some(prefix => callout.to.startsWith(prefix))
      expect(isCommercial, `${slug} -> ${callout.to} is not a commercial destination`).toBe(true)
    })

    it('resolves /solutions/* destinations to a real solution page', () => {
      if (!callout.to.startsWith('/solutions/')) return
      expect(solutionRoutes.has(callout.to), `${slug} -> ${callout.to} does not exist`).toBe(true)
    })

    it('writes a body long enough to reframe the reader as the buyer', () => {
      expect(callout.text.length, `${slug} callout text is too thin to justify the click`).toBeGreaterThan(80)
    })
  })
})
