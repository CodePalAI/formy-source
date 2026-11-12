import { describe, expect, it } from 'vitest'
import { getSolutionPage } from '../../data/seo/solution-pages.js'
import { blogPosts } from '../../data/seo/blog-posts.js'
import { comparisonPages } from '../../data/seo/comparison-pages.js'
import keywordMap from '../../data/seo/keyword-map.json'
import { FALLBACK_PLAN_MATRIX } from '../../lib/billing/plan-matrix.js'
import { solutionPricingRows } from '../../lib/seo/solution-pricing.js'

const owner = getSolutionPage('digital-forms')
const builder = getSolutionPage('online-form-builder')

describe('digital-forms cluster owner (growth #6)', () => {
  it('keeps /solutions/digital-forms as the keyword-map owner', () => {
    expect(keywordMap.clusters.find(c => c.id === 'digital-forms')?.primaryTarget).toBe('/solutions/digital-forms')
  })

  it('answers the buyer questions on the owner page', () => {
    expect(owner.buyerGuide.items.length).toBeGreaterThanOrEqual(5)
    expect(owner.showPricing).toBe(true)
    const slugs = new Set(comparisonPages.map(p => `/compare/${p.slug}`))
    expect(owner.alternatives.items.map(a => a.to)).toEqual(['/compare/google-forms', '/compare/jotform', '/compare/tofsy', '/compare/iforms'])
    for (const alt of owner.alternatives.items) expect(slugs.has(alt.to)).toBe(true)
  })

  it('derives prices and signed quotas from the plan matrix', () => {
    const rows = solutionPricingRows()
    const { tiers } = FALLBACK_PLAN_MATRIX
    expect(rows.map(r => r.key)).toEqual(['free', 'lite', 'basic', 'pro'])
    expect(rows[0].price).toBe('₪0')
    expect(rows[1].price).toContain(String(tiers.lite.price.monthly))
    expect(rows[0].signed).toContain(`${tiers.free.limits.signed_submissions_limit} מסמכים חתומים בכל חודש קלנדרי`)
    expect(rows[2].signed).toContain(String(tiers.basic.limits.signed_submissions_limit))
  })

  it('points sibling pages at the owner with the head anchor', () => {
    const guide = blogPosts.find(p => p.slug === 'how-to-create-a-form')
    expect(guide.commercialCallout.to).toBe('/solutions/digital-forms')
    expect(builder.guideLinks.find(l => l.to === '/solutions/digital-forms')?.label).toContain('טפסים דיגיטליים')
  })

  it('does not let the builder page lead with the owner head terms', () => {
    for (const text of [builder.title, builder.metaTitle]) {
      expect(text).not.toContain('טפסים דיגיטליים')
      expect(text).not.toContain('טופס דיגיטלי')
    }
  })
})
