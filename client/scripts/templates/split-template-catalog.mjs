#!/usr/bin/env node
/**
 * Splits the retired shared template catalog (content.he.json, the two runtime
 * catalogs and pageFallbacks.js) into one file per template under
 * data/templates/content/, plus data/templates/field-fallbacks.json, then
 * proves the new files say exactly what the old ones did as the app read them.
 *
 *   node scripts/templates/split-template-catalog.mjs [--ref <git-ref>] [--check]
 *
 *   --ref <git-ref>  read the retired files at that revision (default: the working tree)
 *   --check          write nothing; fail unless the files on disk already match
 */
import { isDeepStrictEqual } from 'node:util'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { readLegacyTemplateCatalog } from './legacy-template-catalog.mjs'
import { TEMPLATE_CONTENT_ALIASES } from '../../lib/templates/template-content-aliases.js'
import {
  TEMPLATE_CONTENT_DIR,
  TEMPLATE_CONTENT_SCHEMA,
  TEMPLATE_CONTENT_SLUG,
  TEMPLATE_FIELD_FALLBACKS_FILE,
  readTemplateContent,
  readTemplateFieldFallbacks,
  templateContentFileError,
} from '../../lib/templates/template-content-files.mjs'

export const formatTemplateContentFile = entry => `${JSON.stringify(entry, null, 2)}\n`

/**
 * The content files for a parsed legacy catalog: slug → file object, in slug
 * order, and the field fallbacks.
 */
export function splitLegacyTemplateCatalog(legacy) {
  const fallbackSlugs = Object.keys(legacy.pageFallbacks)
  const slugs = [...new Set([...Object.keys(legacy.he), ...fallbackSlugs])].sort()

  const files = new Map()
  for (const slug of slugs) {
    if (!TEMPLATE_CONTENT_SLUG.test(slug)) {
      throw new Error(`"${slug}" cannot be a file name under data/templates/content/`)
    }
    const he = legacy.he[slug]
    const fallback = legacy.pageFallbacks[slug]
    const entry = {
      schema: TEMPLATE_CONTENT_SCHEMA,
      ...(he ? { he } : {}),
      ...(fallback ? { fallback, local_order: fallbackSlugs.indexOf(slug) } : {}),
    }
    const problem = templateContentFileError(entry, slug)
    if (problem) throw new Error(`${slug}: ${problem}`)
    assertSurvivesJson(entry, slug)
    files.set(slug, entry)
  }

  assertSurvivesJson(legacy.fieldFallbacks, 'field-fallbacks')
  return { files, fieldFallbacks: legacy.fieldFallbacks }
}

// JSON drops undefined values, functions and the like, and turns -0 into 0.
// None of that may happen to content on its way into a file.
function assertSurvivesJson(value, label) {
  const roundTrip = JSON.parse(JSON.stringify(value))
  if (!isDeepStrictEqual(roundTrip, value)) {
    throw new Error(`${label}: the content does not survive JSON (an undefined value, a function or similar)`)
  }
}

// What the app rendered from the retired files: the three Hebrew layers merged,
// then the slug alias, applied the way the retired composable applied it.
function legacyEffectiveHe(legacy) {
  const he = { ...legacy.he }
  for (const [slug, source] of Object.entries(TEMPLATE_CONTENT_ALIASES)) {
    if (!he[slug] && he[source]) he[slug] = he[source]
  }
  return he
}

/**
 * The proof: the files on disk, read back the way the app now reads them,
 * against the retired catalog the way the app read that. Returns the list of
 * differences; empty means identical.
 */
export function compareWithLegacy(legacy, { dir = TEMPLATE_CONTENT_DIR, fieldFallbacksFile = TEMPLATE_FIELD_FALLBACKS_FILE } = {}) {
  const problems = []
  const current = readTemplateContent({ dir })
  const expectedHe = legacyEffectiveHe(legacy)

  const heSlugs = new Set([...Object.keys(expectedHe), ...Object.keys(current.he)])
  for (const slug of [...heSlugs].sort()) {
    if (!isDeepStrictEqual(current.he[slug], expectedHe[slug])) problems.push(`he: ${slug} differs`)
  }

  const expectedLocal = Object.values(legacy.pageFallbacks)
  if (!isDeepStrictEqual(current.localTemplates, expectedLocal)) {
    problems.push('local templates: the records differ')
  }
  // isDeepStrictEqual ignores key order, and the record order and key order
  // are both visible on the page.
  if (JSON.stringify(current.localTemplates) !== JSON.stringify(expectedLocal)) {
    problems.push('local templates: the record or key order differs')
  }
  for (const [slug, record] of Object.entries(legacy.pageFallbacks)) {
    if (!isDeepStrictEqual(current.files.get(slug)?.fallback, record)) problems.push(`fallback: ${slug} differs`)
  }

  const fieldFallbacks = readTemplateFieldFallbacks(fieldFallbacksFile)
  if (!isDeepStrictEqual(fieldFallbacks, legacy.fieldFallbacks)
    || JSON.stringify(fieldFallbacks) !== JSON.stringify(legacy.fieldFallbacks)) {
    problems.push('field fallbacks differ')
  }

  return problems
}

function expectedOutputs({ files, fieldFallbacks }) {
  const outputs = new Map()
  for (const [slug, entry] of files) outputs.set(join(TEMPLATE_CONTENT_DIR, `${slug}.json`), formatTemplateContentFile(entry))
  outputs.set(TEMPLATE_FIELD_FALLBACKS_FILE, formatTemplateContentFile(fieldFallbacks))
  return outputs
}

function staleContentFiles(outputs) {
  if (!existsSync(TEMPLATE_CONTENT_DIR)) return []
  return readdirSync(TEMPLATE_CONTENT_DIR)
    .filter(fileName => fileName.endsWith('.json'))
    .map(fileName => join(TEMPLATE_CONTENT_DIR, fileName))
    .filter(path => !outputs.has(path))
}

async function main(argv) {
  const refIndex = argv.indexOf('--ref')
  const ref = refIndex === -1 ? null : argv[refIndex + 1]
  if (refIndex !== -1 && !ref) throw new Error('--ref needs a git revision')
  const check = argv.includes('--check')

  const legacy = await readLegacyTemplateCatalog({ ref })
  const split = splitLegacyTemplateCatalog(legacy)
  const outputs = expectedOutputs(split)
  const stale = staleContentFiles(outputs)

  if (check) {
    const differing = [...outputs].filter(([path, text]) => !existsSync(path) || readFileSync(path, 'utf8') !== text).map(([path]) => path)
    if (differing.length || stale.length) {
      for (const path of differing) console.error(`differs: ${path}`)
      for (const path of stale) console.error(`not in the catalog: ${path}`)
      process.exitCode = 1
      return
    }
  }
  else {
    mkdirSync(TEMPLATE_CONTENT_DIR, { recursive: true })
    for (const path of stale) rmSync(path)
    for (const [path, text] of outputs) writeFileSync(path, text)
  }

  const problems = compareWithLegacy(legacy)
  if (problems.length) {
    for (const problem of problems) console.error(problem)
    process.exitCode = 1
    return
  }

  const heCount = [...split.files.values()].filter(entry => entry.he).length
  const localCount = [...split.files.values()].filter(entry => entry.fallback).length
  console.log(`${check ? 'checked' : 'wrote'} ${split.files.size} template files (${heCount} with Hebrew content, ${localCount} local templates) and field-fallbacks.json; identical to the retired catalog${ref ? ` at ${ref}` : ''}`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message)
    process.exitCode = 1
  })
}
