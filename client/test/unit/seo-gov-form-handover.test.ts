import { describe, expect, it } from 'vitest'
import { blogPosts } from '../../data/seo/blog-posts.js'
import { GOV_FORM_SOURCES } from '../../data/seo/gov-form-sources.js'
import templatePageFallbacks from '../support/template-content.js'

// FORM-HANDOVER CONTRACT for the Israeli government-form explainers.
//
// Measured on 2026-07-30 (GSC, sc-domain:formy.co.il, country=isr, 90d): for
// `טופס 1345`, `טופס 119 מקוון` and `מה זה טופס 119` the page Google ranks is the
// blog EXPLAINER, not the template — 85% and 100% of those impressions
// respectively — and all three sat on page one with zero clicks. The live HTML
// of those guides contained no gov.il link at all: the only path to the actual
// form was a "תבנית דיגיטלית" link 39–74% down the body, i.e. the page sold the
// Formy workflow where the searcher wanted the document.
//
// `toolCallout` is the repo's server-rendered (crawlable, above-the-fold) answer
// to that. This suite pins the honesty half of it: a callout may only promise a
// free official file when the page it points at can actually hand one over.
// It deliberately does NOT force a callout onto every explainer: a promise is
// only true where the registry records a verified direct official file. form-116
// has had one since 2026-10-13, form-250 since 2026-11-06.

const govFormExplainers = blogPosts.filter((post) => /^form-\d+[a-z]?-explained$/.test(post.slug))

// The claim strings the callout copy uses. If a callout makes any of these
// promises it has to be backed by a real, direct, ungated official file.
const OFFICIAL_SOURCE_CLAIM = 'הרשמי של רשות המסים'
const FREE_CLAIM = 'בחינם'
const NO_SIGNUP_CLAIM = 'בלי הרשמה'

// Explainers whose ranking page had the gap above and now carry the handover.
// The Form 1345 and Form 1346 explainers were merged into their form pages on
// 2026-11-06 (docs/seo/decision-log/2026-11-06-helpful-content-forms-1345-and-1346.md),
// and so were the Form 250 and Form 5329 explainers
// (docs/seo/decision-log/2026-11-06-helpful-content-forms-250-and-5329.md),
// and the Form 501 explainer on 2026-11-12
// (docs/seo/decision-log/2026-11-12-official-forms-btl.md).
const HANDOVER_EXPLAINERS = ['form-119-explained']

describe('gov-form explainer → official-form handover contract', () => {
  it('discovers the government-form explainer set', () => {
    expect(govFormExplainers.length).toBeGreaterThanOrEqual(8)
  })

  it.each(HANDOVER_EXPLAINERS)(
    'explainer "%s" hands the searcher a route to the actual form, above the fold',
    (slug) => {
      const post: any = blogPosts.find((entry) => entry.slug === slug)
      expect(post, `${slug} must exist`).toBeTruthy()
      expect(post.toolCallout, `${slug} needs a server-rendered toolCallout`).toBeTruthy()
      const formNumber = (slug.match(/^form-(\d+[a-z]?)-explained$/) || [])[1]
      expect(post.toolCallout.to).toBe(`/templates/form-${formNumber}`)
      expect(post.toolCallout.cta?.trim().length).toBeGreaterThan(0)
    },
  )

  it.each(blogPosts.filter((post: any) => post.toolCallout).map((post: any) => [post.slug, post]))(
    'callout on "%s" points at a real internal page',
    (_slug, post: any) => {
      expect(post.toolCallout.to.startsWith('/')).toBe(true)
      if (post.toolCallout.to.startsWith('/templates/')) {
        const templateSlug = post.toolCallout.to.replace('/templates/', '')
        expect(
          Object.prototype.hasOwnProperty.call(templatePageFallbacks, templateSlug),
          `${post.slug}: /templates/${templateSlug} is not a known template page`,
        ).toBe(true)
      }
    },
  )

  it.each(blogPosts.filter((post: any) => post.toolCallout).map((post: any) => [post.slug, post]))(
    'callout on "%s" only promises a free official file when one actually exists',
    (_slug, post: any) => {
      const text: string = post.toolCallout.text || ''
      const promisesOfficial = text.includes(OFFICIAL_SOURCE_CLAIM)
      if (!promisesOfficial) return

      const templateSlug = String(post.toolCallout.to).replace('/templates/', '')
      const source = GOV_FORM_SOURCES[templateSlug]
      expect(source, `${post.slug}: promises an official file but ${templateSlug} has no registry entry`).toBeTruthy()
      // A direct downloadable file, not a service page — otherwise "הורדה" is a lie.
      expect(
        source.pdfUrl && source.pdfUrl.endsWith('.pdf'),
        `${post.slug}: promises an official PDF but ${templateSlug}.pdfUrl is ${source.pdfUrl}`,
      ).toBeTruthy()
      // The file is served straight off gov.il with no gate, so both of these hold.
      expect(text).toContain(FREE_CLAIM)
      expect(text).toContain(NO_SIGNUP_CLAIM)
    },
  )
})
