#!/usr/bin/env node
// Fails when a page's image files or words are broken, and warns when its
// images wait for a render (docs/seo/images/README.md, "The check"). Reads
// only the repository, so CI and test/unit/page-images.test.ts run it without
// a browser.
//
// A change made elsewhere never fails it: a template whose form or name
// changed, a new indexable page, or a page merged, retired or set to noindex
// is a warning. The page already hides images that picture another form, and
// a page without images keeps its previous share image, so each is only work
// for the next render.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

import {
  PAGE_CARD_ROOT,
  PAGE_FIGURE_ROOT,
  normalizePageImagePath,
  pageImageFamily,
  validatePageImageData,
} from '../../../lib/seo/page-images.js'
import * as templates from './families/templates.mjs'
import {
  IMAGE_MAP_FILE,
  CLIENT_ROOT,
  imageMapSource,
  contentHash,
  familyImageFiles,
  publicFile,
  readPageImageData,
  readPageImageFacts,
  referencedFiles,
  sameJson,
} from './lib.mjs'

export const FAMILY_PAGES = { templates: () => templates.templateImagePages() }
// How each family words its images from a page's facts (families/<family>.mjs).
export const FAMILY_WORDS = { templates: templates.pageWords }

const HOW_TO_FIX = 'run `npm run seo:images:render -- --only <path>` once the change is live, or `npm run seo:images:defer -- --only <path> --reason "..."` to hide its images until then'
const HOW_TO_RENDER = 'run `npm run seo:images:render -- --only <path>` once the page is live'

export function checkPageImages({ records = readPageImageData(), facts = readPageImageFacts(), familyPages = FAMILY_PAGES, familyWords = FAMILY_WORDS } = {}) {
  const errors = []
  const warnings = []
  const pages = new Map()
  for (const [family, list] of Object.entries(familyPages)) {
    for (const page of list()) pages.set(normalizePageImagePath(page.path), { ...page, family })
  }

  const factsByPath = new Map(facts.map(record => [normalizePageImagePath(record.path), record.data]))
  const seen = new Set()
  for (const { path, file, data } of records) {
    const key = normalizePageImagePath(path)
    seen.add(key)
    const where = relative(CLIENT_ROOT, file)
    errors.push(...validatePageImageData(data, { path }).map(message => `${where}: ${message}`))
    const page = pages.get(key)
    if (!page) {
      warnings.push(`${where}: ${path} is no longer an indexable page of a family with images (${Object.keys(familyPages).join(', ')}); delete the file and its facts file`)
    } else if (page.excluded) {
      errors.push(`${where}: ${path} is excluded from page images (${page.excluded}); delete the file`)
    } else if (data.pending) {
      warnings.push(`${path}: images hidden until they are rendered again (${data.pending.reason || 'no reason given'})`)
    } else if (data.inputs?.content !== page.content) {
      warnings.push(`${path}: its images show an older version of the page; ${HOW_TO_FIX.replaceAll('<path>', path)}`)
    }
    errors.push(...checkWords({ path, data, known: factsByPath.get(key), words: familyWords[page?.family ?? pageImageFamily(path)] }))
    for (const { src, bytes } of referencedFiles(data)) {
      const target = publicFile(src)
      if (!existsSync(target)) {
        errors.push(`${where}: ${src} is missing`)
        continue
      }
      const buffer = readFileSync(target)
      const named = src.match(/\.([0-9a-f]{12})\.[a-z]+$/)?.[1]
      if (contentHash(buffer) !== named) errors.push(`${src}: its bytes do not match the hash in its name`)
      if (buffer.length !== bytes) errors.push(`${where}: ${src} is ${buffer.length} bytes, the data says ${bytes}`)
    }
  }

  for (const { path, file } of facts) {
    if (!seen.has(normalizePageImagePath(path))) errors.push(`${relative(CLIENT_ROOT, file)}: ${path} has no page images; delete the file`)
  }

  for (const [key, page] of pages) {
    if (page.excluded || seen.has(key)) continue
    warnings.push(`${page.path}: no page images yet; ${HOW_TO_RENDER.replaceAll('<path>', page.path)}`)
  }

  // /img/og keeps its site-wide cards at the top (npm run seo:og:check); every
  // directory there, and everything under /img/figures, is a page family's.
  for (const root of [PAGE_CARD_ROOT, PAGE_FIGURE_ROOT]) {
    const dir = publicFile(root)
    if (!existsSync(dir)) continue
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const isFamily = entry.isDirectory() && Object.hasOwn(familyPages, entry.name)
      if (entry.isDirectory() ? !isFamily : root === PAGE_FIGURE_ROOT) {
        errors.push(`${root}/${entry.name}: not the directory of a page family with images (${Object.keys(familyPages).join(', ')})`)
      }
      if (!isFamily) continue
      for (const file of readdirSync(join(dir, entry.name), { withFileTypes: true })) {
        if (!file.isFile()) errors.push(`${root}/${entry.name}/${file.name}: not a regular file`)
      }
    }
  }

  const referenced = new Set(records.flatMap(({ data }) => referencedFiles(data).map(file => file.src)))
  for (const src of familyImageFiles()) {
    if (!referenced.has(src)) errors.push(`${src}: no page uses it; delete it (the render script removes old files itself)`)
  }

  const expected = imageMapSource(records)
  const actual = existsSync(IMAGE_MAP_FILE) ? readFileSync(IMAGE_MAP_FILE, 'utf8') : ''
  if (actual !== expected) errors.push(`${relative(CLIENT_ROOT, IMAGE_MAP_FILE)} is out of date; run \`npm run seo:images:render\` (it rewrites the maps without rendering when nothing changed)`)

  for (const { path } of records) {
    if (!Object.hasOwn(familyPages, pageImageFamily(path))) errors.push(`${path}: unknown image family ${pageImageFamily(path)}`)
  }

  return { errors: [...new Set(errors)], warnings }
}

/**
 * The words of a page's images against its facts: the alt text and captions
 * the data carries, and the kicker and headline its card image shows.
 */
function checkWords({ path, data, known, words }) {
  if (!words || data.pending) return []
  if (!known) return [`${path}: no facts file in data/seo/page-image-facts/, so its words cannot be checked; run \`npm run seo:images:render -- --only ${path}\``]
  const expected = words(known.facts)
  const errors = []
  if (!sameJson({ kicker: expected.card.kicker, headline: expected.card.headline }, known.drawn)) {
    errors.push(`${path}: its card shows older words; run \`npm run seo:images:render -- --only ${path}\` to draw it again`)
  }
  const stale = (data.card && data.card.alt !== expected.card.alt)
    || (data.figures || []).some(figure => expected.figures[figure.id]
      && (figure.alt !== expected.figures[figure.id].alt || figure.caption !== expected.figures[figure.id].caption))
  if (stale) errors.push(`${path}: its alt text or captions are older than the words in scripts/seo/page-images/families/; run \`npm run seo:images:render\`, which writes them again without a browser`)
  return errors
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { errors, warnings } = checkPageImages()
  for (const warning of warnings) console.warn(`warn: ${warning}`)
  for (const error of errors) console.error(`error: ${error}`)
  console.error(`page images: ${errors.length} errors, ${warnings.length} warnings`)
  process.exitCode = errors.length ? 1 : 0
}
