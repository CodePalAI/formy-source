import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { legacyPackageSlug } from '../../lib/templates/legacy-template-package.js'

const read = (path: string) => readFileSync(resolve(__dirname, '../..', path), 'utf8')

describe('legacyPackageSlug', () => {
  it('is the slug of a template that is not owned', () => {
    expect(legacyPackageSlug({ slug: 'form-101' })).toBe('form-101')
    expect(legacyPackageSlug({ slug: 'form-101', provenance: { origin: 'api' } })).toBe('form-101')
  })

  it('is null for a Formy-owned template, however the ownership is recorded', () => {
    expect(legacyPackageSlug({ slug: 'form-101', origin: 'formy' })).toBeNull()
    expect(legacyPackageSlug({ slug: 'form-101', provenance: { origin: 'formy' } })).toBeNull()
    expect(legacyPackageSlug({ slug: 'form-101', provenance: { origin: 'formy' } }, 'form-101')).toBeNull()
  })

  it('is the route slug while there is no template yet, and null without either', () => {
    expect(legacyPackageSlug(null, 'form-101')).toBe('form-101')
    expect(legacyPackageSlug(undefined)).toBeNull()
  })
})

// test/nuxt/template-owned-legacy-guard.spec.ts proves the rendered page; this
// names the rule where a new package would break it.
describe('the template page selects its per-template packages through the gate', () => {
  const page = read('pages/templates/[slug].vue')
  const footer = read('components/pages/templates/TemplatePageFooter.vue')

  it('compares no slug but the gated one', () => {
    expect(page.match(/(?:localizedTemplate|template)\.value\??\.slug\s*===|route\.params\.slug\s*===/g)).toBeNull()
    expect(footer.match(/props\.templateSlug\s*===|includes\(props\.templateSlug\)/g)).toBeNull()
  })

  it('looks a template up in the slug-keyed registries by the gated slug only', () => {
    const lookups = [...page.matchAll(/\b(getGovFormSource|ogCardForTemplateSlug|getTemplateFieldFallback)\(([^)]*)\)/g)]
    expect(lookups.length).toBeGreaterThan(0)
    expect(lookups.filter(([, , argument]) => !/^legacy(?:Route)?Slug\.value$/.test(argument.trim())).map(([call]) => call)).toEqual([])
  })
})
