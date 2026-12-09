#!/usr/bin/env node
// Fails when a page's image files or words are broken, and warns when its
// images wait for a render (docs/seo/images/README.md, "The check"). Reads
// only the repository, so CI and test/unit/page-images.test.ts run it without
// a browser.
//
// A change made elsewhere fails it once: an indexable page with no images of
// its own, since it would share the site's default card. Deferring the page
// (seo:images:defer, with a reason) turns that into a warning until its
// render. Any other change made elsewhere is a warning: a template whose form
// or name changed before the branch, or a page merged, retired or set to
// noindex. The page already hides images that picture another form, so each is
// only work for the next render. A change to the renderer itself (lib.mjs,
// rendererVersion) fails it until the images are drawn again.
//
// The figures inside blog posts and template pages are held to their entries
// and their pages' words (families/blog-figures.mjs, checkBodyFigures): an
// entry that cannot be shown as written fails it, and a figure its page hides
// is a warning.
//
// The feature pages' own captures are held to their records
// (feature-captures.mjs): a master missing or changed fails it, and one whose
// scene changed since it was captured is a warning.
//
// Run as a command, it also fails on the template figures and heroes the
// branch itself makes stale (branch-stale.mjs): current at its merge base
// with origin/main, or at `--base <revision>`, and stale now.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

import {
  PAGE_CARD_ROOT,
  PAGE_FIGURE_ROOT,
  PAGE_IMAGE_FAMILIES,
  isPageBodyFigure,
  normalizePageImagePath,
  pageImageFamily,
  validatePageImageData,
} from '../../../lib/seo/page-images.js'
import { howToVideoCatalog } from '../../../data/seo/how-to-videos.catalog.js'
import { branchStaleErrors, branchStaleFigures } from './branch-stale.mjs'
import { checkFeatureCaptures } from './feature-captures.mjs'
import { checkBodyFigures } from './families/blog-figures.mjs'
import { cardRegistry, checkCardEntries } from './families/cards.mjs'
import { KINDS, imagePages, pagesByFamily } from './families/index.mjs'
import {
  CLIENT_ROOT,
  contentHash,
  diagramRendererVersion,
  drawnWords,
  familyImageFiles,
  fanRendererVersion,
  heroRendererVersion,
  imageMaps,
  publicFile,
  readPageImageData,
  readPageImageFacts,
  referencedFiles,
  rendererVersion,
  sameJson,
  showsFan,
} from './lib.mjs'

const HOW_TO_FIX = 'run `npm run seo:images:render -- --only <path>` once the change is live, or `npm run seo:images:defer -- --only <path> --reason "..."` to hide its images until then'
const HOW_TO_RENDER = 'run `npm run seo:images:render -- --only <path>` once the page is live'
const HOW_TO_DEFER = 'until then, `npm run seo:images:defer -- --only <path> --reason "..."` lets it wait'

/**
 * `familyPages` maps each image family to a function that lists its pages
 * (`{ path, content, kind?, excluded?, missing?, sources? }`); by default,
 * every indexable page (families/index.mjs), with the card entries checked too.
 * `renderer` is the renderer version every record's images must come from,
 * `heroRenderer` the one every hero must come from (hero.mjs),
 * `diagramRenderer` the one every diagram inside a post must come from
 * (diagram.mjs) and `fanRenderer` the one every card with two or three phones
 * must come from (fan.mjs); by default the current ones for the repository's
 * records, and none for records passed in.
 */
export function checkPageImages({ records, facts = readPageImageFacts(), familyPages, registry, kinds = KINDS, renderer, heroRenderer, diagramRenderer, fanRenderer } = {}) {
  const expectedRenderer = renderer ?? (records === undefined ? rendererVersion() : null)
  const expectedHeroRenderer = heroRenderer ?? (records === undefined ? heroRendererVersion() : null)
  const expectedDiagramRenderer = diagramRenderer ?? (records === undefined ? diagramRendererVersion() : null)
  const expectedFanRenderer = fanRenderer ?? (records === undefined ? fanRendererVersion() : null)
  records ??= readPageImageData()
  const errors = []
  const warnings = []
  const olderRenderer = []
  const entries = registry ?? (familyPages ? null : cardRegistry())
  if (!familyPages) {
    const all = imagePages({ records, facts, registry: entries })
    familyPages = Object.fromEntries(Object.entries(pagesByFamily(all)).map(([family, list]) => [family, () => list]))
  }
  const pages = new Map()
  for (const [family, list] of Object.entries(familyPages)) {
    for (const page of list()) pages.set(normalizePageImagePath(page.path), { kind: 'template', ...page, family })
  }
  if (entries) {
    const result = checkCardEntries({ registry: entries, pages: [...pages.values()] })
    errors.push(...result.errors)
    warnings.push(...result.warnings)
    const body = checkBodyFigures({ registry: entries, pages, records, diagramRenderer: expectedDiagramRenderer })
    errors.push(...body.errors)
    warnings.push(...body.warnings)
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
    } else if (page.missing) {
      warnings.push(`${path}: ${page.missing}, so its images are older than it; add the entry and ${HOW_TO_RENDER.replaceAll('<path>', path)}`)
    } else if (data.inputs?.content !== page.content) {
      warnings.push(`${path}: its images show an older version of the page; ${HOW_TO_FIX.replaceAll('<path>', path)}`)
    }
    // A page whose card cannot be drawn again keeps the warning below instead.
    const drawable = page && !page.excluded && !page.missing && !data.pending && !page.sources?.problems?.length && !page.heroSources?.problems?.length
    if (drawable && ((expectedRenderer && data.inputs?.renderer !== expectedRenderer)
      || (expectedHeroRenderer && page.entry?.hero && data.inputs?.content === page.content && data.inputs?.hero !== expectedHeroRenderer)
      || (expectedFanRenderer && showsFan(page) && data.inputs?.fan !== expectedFanRenderer))) olderRenderer.push(path)
    for (const problem of page?.sources?.problems || []) warnings.push(`${path}: its card cannot be drawn again: ${problem}`)
    for (const problem of page?.heroSources?.problems || []) warnings.push(`${path}: its hero cannot be drawn again: ${problem}`)
    const kind = page?.kind ?? factsByPath.get(key)?.facts?.kind ?? 'template'
    errors.push(...checkWords({ path, data, known: factsByPath.get(key), words: kinds[kind]?.pageWords }))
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

  if (olderRenderer.length) {
    errors.push(`${olderRenderer.length} pages show images drawn by an older renderer (${olderRenderer.slice(0, 5).join(', ')}${olderRenderer.length > 5 ? ', ...' : ''}): scripts/seo/page-images/card.mjs, encode.mjs, fan.mjs, hero.mjs or families/cards-render.mjs changed since. Run \`npm run seo:images:render\`, which draws them again; against a local build of this commit (--base-url, --site-version) when the live site does not show its templates yet`)
  }

  for (const { path, file } of facts) {
    if (!seen.has(normalizePageImagePath(path))) errors.push(`${relative(CLIENT_ROOT, file)}: ${path} has no page images; delete the file`)
  }

  // Without images of its own, a page shares the site's default card, and a
  // template shows no preview of its form.
  for (const [key, page] of pages) {
    if (page.excluded || seen.has(key)) continue
    const howTo = `${HOW_TO_RENDER}; ${HOW_TO_DEFER}`.replaceAll('<path>', page.path)
    errors.push(page.missing
      ? `${page.path}: no card of its own (${page.missing}); add the entry and ${howTo}`
      : `${page.path}: no page images of its own; ${howTo}`)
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

  for (const [file, expected] of imageMaps(records)) {
    const actual = existsSync(file) ? readFileSync(file, 'utf8') : ''
    if (actual !== expected) errors.push(`${relative(CLIENT_ROOT, file)} is out of date; run \`npm run seo:images:render\` (it rewrites the maps without rendering when nothing changed)`)
  }

  for (const { path } of records) {
    const family = pageImageFamily(path)
    if (!Object.hasOwn(familyPages, family)) errors.push(`${path}: unknown image family ${family}`)
    else if (!PAGE_IMAGE_FAMILIES.includes(family)) errors.push(`${path}: add ${family} to PAGE_IMAGE_FAMILIES in lib/seo/page-images.js`)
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
  if (!sameJson(drawnWords(expected.card), known.drawn)) {
    errors.push(`${path}: its card shows older words; run \`npm run seo:images:render -- --only ${path}\` to draw it again`)
  }
  const stale = (data.card && data.card.alt !== expected.card.alt)
    || (data.figures || []).some(figure => !isPageBodyFigure(figure) && expected.figures[figure.id]
      && (figure.alt !== expected.figures[figure.id].alt || figure.caption !== expected.figures[figure.id].caption))
  if (stale) errors.push(`${path}: its alt text or captions are older than the words in scripts/seo/page-images/families/; run \`npm run seo:images:render\`, which writes them again without a browser`)
  return errors
}

/**
 * A video watch page shares its poster, not a card, so the poster's alt text
 * lives in the video catalog (`posterAlt`). It describes one recording's
 * poster; after a new recording the page says the title instead, and this
 * warns until someone describes the new frame.
 */
export function checkVideoPosters({ catalog = howToVideoCatalog, timeline = readVideoTimeline() } = {}) {
  const warnings = []
  for (const { slug, posterAlt } of catalog) {
    const version = timeline[slug]?.version
    if (!version) continue
    const where = `/videos/${slug}`
    const file = `public/video/how-to/${slug}.${version}.jpg`
    if (!posterAlt?.text) warnings.push(`${where}: its poster has no alt text, so the page says the title; describe ${file} in posterAlt (data/seo/how-to-videos.catalog.js)`)
    else if (posterAlt.version !== version) warnings.push(`${where}: posterAlt describes the poster of recording ${posterAlt.version}, not ${version}, so the page says the title; describe ${file} and set its version`)
  }
  return warnings
}

function readVideoTimeline() {
  return JSON.parse(readFileSync(join(CLIENT_ROOT, 'data/seo/how-to-videos.timeline.json'), 'utf8'))
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { errors, warnings } = checkPageImages()
  warnings.push(...checkVideoPosters())
  const features = checkFeatureCaptures()
  errors.push(...features.errors)
  warnings.push(...features.warnings)
  const baseAt = process.argv.indexOf('--base')
  const branch = branchStaleFigures(baseAt > -1 ? { named: process.argv[baseAt + 1] || '' } : {})
  if (branch.note) warnings.push(branch.note)
  warnings.push(...branch.warnings)
  errors.push(...branchStaleErrors(branch))
  for (const warning of warnings) console.warn(`warn: ${warning}`)
  for (const error of errors) console.error(`error: ${error}`)
  console.error(`page images: ${errors.length} errors, ${warnings.length} warnings`)
  process.exitCode = errors.length ? 1 : 0
}
