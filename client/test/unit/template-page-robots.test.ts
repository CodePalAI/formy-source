import { describe, expect, it } from 'vitest'
import { settledTemplatePageRobots, templatePageRobots } from '../../lib/templates/template-page-robots.js'

describe('template page robots', () => {
  it('leaves a listed template indexable', () => {
    expect(templatePageRobots({ template: { slug: 'listed', publicly_listed: true }, unavailable: false })).toBeNull()
  })

  it('keeps a missing or unlisted template out of the index', () => {
    expect(templatePageRobots({ template: null, unavailable: false })).toBe('noindex, nofollow')
    expect(templatePageRobots({ template: { slug: 'draft', publicly_listed: false }, unavailable: false }))
      .toBe('noindex, nofollow')
  })

  it('never noindexes a template that could not be loaded', () => {
    // The page answers 503 with Retry-After: a crawler should come back, not drop it.
    expect(templatePageRobots({ template: null, unavailable: true })).toBeNull()
  })
})

describe('template page robots in the browser', () => {
  it('keeps the server answer while the template is still loading', () => {
    // Google's renderer fetched the template slowly or not at all: the page it
    // indexes must still carry what the server decided.
    expect(settledTemplatePageRobots({ pending: true, serverRobots: null, template: null, unavailable: false }))
      .toBeNull()
    expect(settledTemplatePageRobots({ pending: true, serverRobots: 'noindex, nofollow', template: null, unavailable: false }))
      .toBe('noindex, nofollow')
  })

  it('waits with no directive after a client-side navigation', () => {
    expect(settledTemplatePageRobots({ pending: true, template: null, unavailable: false })).toBeNull()
  })

  it('follows the settled template once it has loaded', () => {
    expect(settledTemplatePageRobots({ pending: false, serverRobots: null, template: { slug: 'draft', publicly_listed: false }, unavailable: false }))
      .toBe('noindex, nofollow')
    expect(settledTemplatePageRobots({ pending: false, serverRobots: 'noindex, nofollow', template: { slug: 'listed', publicly_listed: true }, unavailable: false }))
      .toBeNull()
  })

  it('never noindexes a template the browser could not load', () => {
    expect(settledTemplatePageRobots({ pending: false, serverRobots: null, template: null, unavailable: true })).toBeNull()
  })
})
