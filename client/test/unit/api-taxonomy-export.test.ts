import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import clientTypes from '../../data/forms/templates/types.json'
import clientIndustries from '../../data/forms/templates/industries.json'
import metaHe from '../../data/forms/templates/meta.he.js'
import templatePageFallbacks from '../support/template-content.js'
import { buildApiTaxonomy } from '../../scripts/export-api-taxonomy.mjs'

// The template taxonomy is duplicated: the client copy drives /templates/types/*,
// /templates/industries/*, the sitemap and the indexability contract, while the API
// copy backs Template::getAllTypes()/getAllIndustries() and constrains which categories
// GenerateTemplateMetadataPrompt may assign to an AI-generated template.
//
// They had silently drifted to 96 vs 47 types and 60 vs 32 industries, so generated
// templates could not be filed under any of the newer categories. These specs make that
// drift un-mergeable: CI runs `npm run test`, so adding a category on one side without
// running `node scripts/export-api-taxonomy.mjs` fails the build.

const apiTaxonomyPath = (fileName: string) =>
  resolve(__dirname, '../../../api/resources/data/forms/templates', fileName)

const readApiTaxonomy = (fileName: string) =>
  JSON.parse(readFileSync(apiTaxonomyPath(fileName), 'utf8'))

const taxonomies = [
  {
    label: 'types',
    fileName: 'types.json',
    client: clientTypes as Record<string, any>,
    hebrew: (metaHe as any).types ?? {},
    templateKey: 'types',
  },
  {
    label: 'industries',
    fileName: 'industries.json',
    client: clientIndustries as Record<string, any>,
    hebrew: (metaHe as any).industries ?? {},
    templateKey: 'industries',
  },
]

describe.each(taxonomies)('api $label taxonomy', ({ fileName, client, hebrew, templateKey }) => {
  const api = readApiTaxonomy(fileName)

  it('covers exactly the same slugs as the client taxonomy', () => {
    // Deliberately not a byte-comparison against the generator: this asserts the
    // property we care about no matter how either file was produced.
    expect(Object.keys(api).sort()).toEqual(Object.keys(client).sort())
  })

  it('is a fixed point of the generator — re-run `node scripts/export-api-taxonomy.mjs`', () => {
    expect(api).toEqual(buildApiTaxonomy(client, hebrew, api))
  })

  it('keys every entry by its own slug', () => {
    for (const [slug, entry] of Object.entries<any>(api)) {
      expect(entry.slug, `${slug} is keyed inconsistently`).toBe(slug)
    }
  })

  it('gives every entry the fields the AI metadata prompt reads', () => {
    for (const [slug, entry] of Object.entries<any>(api)) {
      expect(Object.keys(entry).sort(), `${slug} has unexpected fields`).toEqual(
        ['description', 'meta_description', 'meta_title', 'name', 'slug'],
      )
      expect(entry.name, `${slug} has no name`).toBeTruthy()
    }
  })

  it('names every entry in Hebrew', () => {
    const untranslated = Object.entries<any>(api)
      .filter(([, entry]) => !/[\u0590-\u05FF]/.test(entry.name))
      .map(([slug]) => slug)

    expect(untranslated, `untranslated ${fileName} names: ${untranslated.join(', ')}`).toEqual([])
  })

  it('recognises every category the shipped templates are filed under', () => {
    const used = new Set<string>()
    for (const template of Object.values<any>(templatePageFallbacks as Record<string, any>)) {
      for (const slug of template[templateKey] ?? []) {
        used.add(slug)
      }
    }

    const unknown = [...used].filter(slug => !(slug in api))

    expect(unknown, `templates filed under unknown ${templateKey}: ${unknown.join(', ')}`).toEqual([])
  })
})
