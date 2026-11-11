import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import templatePageFallbacks, { ownTemplateContentHe } from '../support/template-content.js'
import { canonicalTemplateSlug } from '../../lib/seo/internal-ref.js'
import { mergeLocalOnlyTemplates } from '../../lib/templates/local-only-templates.js'
import templateTypes from '../../data/forms/templates/types.json'
import templateIndustries from '../../data/forms/templates/industries.json'

// Templates authored only as local content-file fallbacks (never seeded into the API) still
// get a real, indexed /templates/<slug> page and a sitemap entry. Until
// 2026-08-17 the gallery, the type hubs and the in-app picker all read the API
// list alone, so those 33 pages were orphaned: a customer searching the
// template gallery for "ועד בית" found nothing, and Google saw 1 referring URL
// for /templates/building-committee-receipt-template.
//
// These specs lock the fix: the local catalog is merged into the list query,
// and every local entry carries the card data the gallery needs to render it.

const clientRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

const localizedSlugs = new Set(Object.keys(ownTemplateContentHe as Record<string, unknown>))

const localTemplates = Object.values(templatePageFallbacks as Record<string, any>)

// Forms every kind of business uses. Their one industry was business_forms,
// which the 2026-11-05 hub merges dropped as not an industry
// (docs/seo/decision-log/2026-11-05-helpful-content-template-hub-merges.md):
// they list on /templates and on their type hubs.
const CROSS_INDUSTRY_LOCAL_TEMPLATES = new Set([
  'contract-proposal-submission-form-template',
  'supplier-rfp-response-form-template',
  'workplace-visitor-sign-in-form-template',
])

describe('mergeLocalOnlyTemplates', () => {
  it('appends local templates that the API does not serve', () => {
    const merged = mergeLocalOnlyTemplates(
      [{ slug: 'from-api' }],
      [{ slug: 'local-only' }],
    )

    expect(merged.map((template: any) => template.slug)).toEqual(['from-api', 'local-only'])
  })

  it('never duplicates a template the API has since imported', () => {
    const merged = mergeLocalOnlyTemplates(
      [{ slug: 'shared', name: 'From API' }],
      [{ slug: 'shared', name: 'Local copy' }],
    )

    expect(merged).toHaveLength(1)
    expect(merged[0].name).toBe('From API')
  })

  it('leaves "my templates" untouched so local entries never look user-owned', () => {
    const mine = [{ slug: 'mine' }]

    expect(mergeLocalOnlyTemplates(mine, [{ slug: 'local-only' }], { onlymy: true }))
      .toEqual(mine)
  })

  it('honours a requested page size', () => {
    const merged = mergeLocalOnlyTemplates(
      [{ slug: 'a' }, { slug: 'b' }],
      [{ slug: 'c' }, { slug: 'd' }],
      { limit: 3 },
    )

    expect(merged.map((template: any) => template.slug)).toEqual(['a', 'b', 'c'])
  })

  it('passes a non-array response straight through', () => {
    expect(mergeLocalOnlyTemplates(undefined as any, localTemplates)).toBeUndefined()
  })
})

describe('local template gallery coverage', () => {
  it('gives every local template the card data the gallery renders', () => {
    const problems: string[] = []

    for (const template of localTemplates) {
      const { slug } = template

      // localizeTemplates() drops anything without a Hebrew overlay, so an
      // un-localized local entry would be merged in and then silently filtered
      // back out — an invisible page all over again.
      if (!localizedSlugs.has(slug)) {
        problems.push(`${slug}: no Hebrew overlay, so the gallery filters it out`)
      }

      if (!template.name) problems.push(`${slug}: missing name`)
      if (!template.short_description) problems.push(`${slug}: missing short_description`)

      // Type and industry hubs filter on these arrays; empty means the template
      // is reachable from /templates but from no category hub.
      if (!Array.isArray(template.types) || template.types.length === 0) {
        problems.push(`${slug}: no types, so it appears on no type hub`)
      }
      const hasIndustries = Array.isArray(template.industries) && template.industries.length > 0
      if (!hasIndustries && !CROSS_INDUSTRY_LOCAL_TEMPLATES.has(slug)) {
        problems.push(`${slug}: no industries, so it appears on no industry hub`)
      }
      if (hasIndustries && CROSS_INDUSTRY_LOCAL_TEMPLATES.has(slug)) {
        problems.push(`${slug}: has industries now, so drop it from CROSS_INDUSTRY_LOCAL_TEMPLATES`)
      }
    }

    expect(problems, problems.join('\n')).toEqual([])
  })

  it('tags every local template with type and industry slugs the hubs know', () => {
    // A hub filters on `types`/`industries` membership. A slug that is absent
    // from types.json / industries.json matches no hub at all, so the template
    // silently loses that category's internal link (found on the Israeli tax
    // forms, which carried the industry slug `human_resources_forms` in their
    // `types` array).
    const knownTypes = new Set(Object.keys(templateTypes as Record<string, unknown>))
    const knownIndustries = new Set(Object.keys(templateIndustries as Record<string, unknown>))

    // The API seeds its rows from these same records (formy:seed-local-templates
    // reads the content files), so this covers its copy too. Live rows that
    // referenced slugs no hub exists for (`wholesale_forms`, `leave_request_forms`,
    // `nonprofit_forms`, ...) are repaired by `php artisan formy:repair-template-taxonomy`,
    // which fails on any slug it has no mapping for; this spec keeps the committed
    // data from reintroducing them.
    const unknown = localTemplates.flatMap(template => [
      ...(template.types ?? [])
        .filter((type: string) => !knownTypes.has(type))
        .map((type: string) => `${template.slug} type:${type}`),
      ...(template.industries ?? [])
        .filter((industry: string) => !knownIndustries.has(industry))
        .map((industry: string) => `${template.slug} industry:${industry}`),
    ])

    expect(unknown, `unknown taxonomy slugs: ${unknown.join(', ')}`).toEqual([])
  })

  it('points every local template card at an image that exists', () => {    const broken = localTemplates
      .map(template => template.image_url)
      .filter(url => typeof url === 'string' && url.startsWith('/'))
      .filter(url => !fs.existsSync(path.join(clientRoot, 'public', url)))

    expect(broken, `missing template card images: ${broken.join(', ')}`).toEqual([])
  })

  it('only cross-links related templates that actually exist', () => {
    const knownSlugs = new Set([
      ...localizedSlugs,
      ...Object.keys(templatePageFallbacks as Record<string, unknown>),
    ])

    // The page resolves a redirected slug to its destination before it asks
    // for the card (relatedTemplateSlugs in pages/templates/[slug].vue).
    const dangling = localTemplates.flatMap(template =>
      (template.related_templates ?? [])
        .filter((related: string) => !knownSlugs.has(canonicalTemplateSlug(related)))
        .map((related: string) => `${template.slug} -> ${related}`),
    )

    expect(dangling, `dangling related_templates: ${dangling.join(', ')}`).toEqual([])
  })
})

// Once the API seeds the same catalog (api migration 2026_08_17_000000), these
// templates arrive from *both* sources. The seeded row only carries the columns
// the `templates` table has, so the detail page must keep layering the fallback
// underneath it for the SEO-only fields, and the list must not double-render.
describe('behaviour once the local catalog is seeded into the API', () => {
  const seededColumns = [
    'name',
    'slug',
    'description',
    'short_description',
    'image_url',
    'structure',
    'questions',
    'industries',
    'types',
    'related_templates',
  ]

  const asSeededApiRow = (template: Record<string, any>, index: number) => {
    const row: Record<string, any> = { id: 9000 + index, publicly_listed: true }
    for (const column of seededColumns) {
      row[column] = template[column]
    }
    return row
  }

  const seededApiList = localTemplates.map(asSeededApiRow)

  it('does not duplicate templates that now exist in both sources', () => {
    const merged = mergeLocalOnlyTemplates(seededApiList, localTemplates, {})
    const slugs = merged.map(template => template.slug)

    expect(merged).toHaveLength(seededApiList.length)
    expect(new Set(slugs).size).toBe(slugs.length)
  })

  it('keeps the fallback-only SEO fields when the API row wins the merge', () => {
    // Mirrors mergeWithFallback() in composables/query/useTemplates.js.
    const seoOnlyFields = ['seo_title', 'seo_description', 'h1', 'cover_image_url', 'download_url']

    for (const [index, fallback] of localTemplates.entries()) {
      const apiRow = asSeededApiRow(fallback, index)
      const merged = { ...fallback, ...apiRow }

      for (const field of seoOnlyFields) {
        if (fallback[field] === undefined) {
          continue
        }
        expect(merged[field], `${fallback.slug}.${field} lost after seeding`).toEqual(fallback[field])
      }

      expect(merged.structure?.properties?.length).toBeGreaterThan(0)
    }
  })
})
