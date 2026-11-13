import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import metadata from '../../data/forms/templates/meta.he.js'
import { ENTRY_PARSERS } from '../../scripts/seo/lastmod-entry-parsers.mjs'

const source = readFileSync(new URL('../../data/forms/templates/meta.he.js', import.meta.url), 'utf8')
const generator = readFileSync(new URL('../../scripts/generate-sitemap-lastmod.mjs', import.meta.url), 'utf8')

describe('localized taxonomy freshness', () => {
  it.each([
    ['types', 'taxonomyTypes'],
    ['industries', 'taxonomyIndustries'],
  ] as const)('dates the actual %s overrides independently', (group, parser) => {
    const entries = ENTRY_PARSERS[parser](source)
    expect([...entries.keys()].sort()).toEqual(Object.keys(metadata[group]).sort())
    expect(generator).toContain(`['client/data/forms/templates/meta.he.js', '${parser}']`)
  })

  it('does not treat one localized entry edit as a change to every hub', () => {
    const before = ENTRY_PARSERS.taxonomyTypes(source)
    const after = ENTRY_PARSERS.taxonomyTypes(source.replace('טפסי מועמדות והצטרפות', 'טפסי מועמדות חדשים'))
    expect([...before.keys()].filter(key => before.get(key) !== after.get(key))).toEqual(['application_forms'])
    expect(ENTRY_PARSERS.taxonomyIndustries(source.replace('טפסי מועמדות והצטרפות', 'טפסי מועמדות חדשים')))
      .toEqual(ENTRY_PARSERS.taxonomyIndustries(source))
  })

  it('keeps quoted keys and nested braces intact when slicing catalogs', () => {
    const entries = ENTRY_PARSERS.keyedCatalog(`
 'first-entry': { name: 'A } label', nested: { value: 'kept' } },
 second_entry: { name: 'Second' },
 ['third-entry']: { name: 'Third' },
`)
    expect([...entries.keys()]).toEqual(['first-entry', 'second_entry', 'third-entry'])
    expect(entries.get('first-entry')).toContain("nested: { value: 'kept' }")
  })

  it('supports historical quoted taxonomy group names', () => {
    const entries = ENTRY_PARSERS.taxonomyTypes(`
export default {
 "types": {
  request_forms: { name: 'Request forms' },
 },
 "industries": {
  business_forms: { name: 'Business forms' },
 },
}`)
    expect([...entries.keys()]).toEqual(['request_forms'])
  })

  it.each(['summer_camps_forms', 'construction_forms'] as const)('keeps the %s description within the mobile snippet budget', (slug) => {
    expect(metadata.industries[slug].meta_description.length).toBeLessThanOrEqual(160)
  })
})
