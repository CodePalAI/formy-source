import { describe, expect, it } from 'vitest'
import {
  BUSINESS_TEMPLATE_SLUGS,
  FEATURED_TEMPLATE_SLUGS,
  featuredTemplates,
  orderGalleryTemplates,
} from '../../lib/templates/gallery'
import {
  TEMPLATE_SEARCH_MODES,
  buildTemplateSearchIndex,
  searchTemplateIndex,
} from '../../lib/templates/template-search'

describe('template workspace gallery', () => {
  it('features only available curated templates, in the chosen order', () => {
    const rows = [
      { slug: 'unfeatured' },
      { slug: FEATURED_TEMPLATE_SLUGS[2] },
      { slug: FEATURED_TEMPLATE_SLUGS[0] },
    ]
    expect(featuredTemplates(rows)).toEqual([rows[2], rows[1]])
    expect(featuredTemplates([])).toEqual([])
  })

  it('matches Hebrew with niqqud, mixed case and separate words', () => {
    const template = { slug: 'vip-feedback', name: 'שְׁאֵלוֹן למשוב לקוחות VIP' }
    const index = buildTemplateSearchIndex([template])
    expect(searchTemplateIndex(index, 'שאלון לקוחות vip')).toEqual({ mode: TEMPLATE_SEARCH_MODES.MATCH, results: [template] })
    expect(searchTemplateIndex(index, 'שאלון הרשמה', { fuzzy: false }).mode).toBe(TEMPLATE_SEARCH_MODES.PARTIAL)
    expect(searchTemplateIndex(index, 'הרשמה', { fuzzy: false })).toEqual({ mode: TEMPLATE_SEARCH_MODES.NONE, results: [] })
    expect(searchTemplateIndex(index, '  ')).toEqual({ mode: TEMPLATE_SEARCH_MODES.BROWSE, results: [template] })
  })

  it('prioritizes everyday business tasks without dropping or mutating other templates', () => {
    const rows = [
      { slug: 'alumni-template' },
      { slug: BUSINESS_TEMPLATE_SLUGS[2] },
      { slug: 'another-template' },
      { slug: BUSINESS_TEMPLATE_SLUGS[0] },
    ]
    expect(orderGalleryTemplates(rows)).toEqual([rows[3], rows[1], rows[0], rows[2]])
    expect(rows[0].slug).toBe('alumni-template')
    expect(orderGalleryTemplates([])).toEqual([])
  })

  it('searches localized categories and industries without requiring HTML prose', () => {
    const template = {
      name: 'תיאום פגישה',
      short_description: 'קבלת פרטי פונים',
      slug: 'appointment-request',
      types: ['appointment_forms', 'unknown'],
      industries: ['services'],
    }
    const index = buildTemplateSearchIndex([template], {
      types: new Map([['appointment_forms', { name: 'קביעת תורים' }]]),
      industries: new Map([['services', { name: 'שירותים' }]]),
    })
    for (const query of ['תורים שירותים', 'פרטי', 'APPOINTMENT']) {
      expect(searchTemplateIndex(index, query, { fuzzy: false })).toEqual({ mode: TEMPLATE_SEARCH_MODES.MATCH, results: [template] })
    }
    expect(searchTemplateIndex(index, 'undefined', { fuzzy: false }).results).toEqual([])
  })
})
