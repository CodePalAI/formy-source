#!/usr/bin/env node
/**
 * Regenerates the API's template taxonomy from the client's.
 *
 * There are two copies of this taxonomy and they had drifted badly:
 *
 *   client/data/forms/templates/{types,industries}.json  96 types / 60 industries
 *   api/resources/data/forms/templates/{types,industries}.json  47 / 32
 *
 * The client copy is the real one — it drives /templates/types/* and
 * /templates/industries/*, the sitemap and the indexability contract, with
 * Hebrew layered on from meta.he.js. The API copy feeds Template::getAllTypes()
 * / getAllIndustries(), whose only consumer is GenerateTemplateMetadataPrompt:
 * it constrains which categories the AI may assign to a generated template. With
 * half the taxonomy missing, generated templates could never be filed under the
 * newer categories.
 *
 * Generation rules, in order of preference per field:
 *   name         meta.he.js (canonical Hebrew — it is what the hub pages render)
 *   meta fields  meta.he.js, else the Hebrew already in the API file, else the
 *                client's English. Nothing already translated is thrown away.
 *
 * Usage: node scripts/export-api-taxonomy.mjs
 * Drift is caught by test/unit/api-taxonomy-export.test.ts, which asserts the
 * two slug sets are identical regardless of how the files were produced.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import clientTypes from '../data/forms/templates/types.json' with { type: 'json' }
import clientIndustries from '../data/forms/templates/industries.json' with { type: 'json' }
import metaHe from '../data/forms/templates/meta.he.js'

const clientRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const apiTaxonomyDir = resolve(clientRoot, '../api/resources/data/forms/templates')

const FIELDS = ['meta_title', 'meta_description', 'description']

const readJson = (path) => {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    return {}
  }
}

const firstNonEmpty = (...values) =>
  values.find(value => typeof value === 'string' && value.trim() !== '') ?? ''

export const buildApiTaxonomy = (clientTaxonomy, hebrewOverlay = {}, existingApiTaxonomy = {}) => {
  const output = {}

  for (const slug of Object.keys(clientTaxonomy).sort()) {
    const base = clientTaxonomy[slug] ?? {}
    const hebrew = hebrewOverlay[slug] ?? {}
    const existing = existingApiTaxonomy[slug] ?? {}

    const entry = {
      name: firstNonEmpty(hebrew.name, existing.name, base.name, slug),
      slug,
    }

    for (const field of FIELDS) {
      entry[field] = firstNonEmpty(hebrew[field], existing[field], base[field])
    }

    output[slug] = entry
  }

  return output
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const targets = [
    ['types.json', clientTypes, metaHe.types ?? {}],
    ['industries.json', clientIndustries, metaHe.industries ?? {}],
  ]

  for (const [fileName, clientTaxonomy, hebrewOverlay] of targets) {
    const path = resolve(apiTaxonomyDir, fileName)
    const built = buildApiTaxonomy(clientTaxonomy, hebrewOverlay, readJson(path))

    writeFileSync(path, `${JSON.stringify(built, null, 2)}\n`, 'utf8')
    console.log(`Wrote ${Object.keys(built).length} entries to ${path}`)
  }
}
