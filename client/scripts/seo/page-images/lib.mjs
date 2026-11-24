// Shared pieces of the page image pipeline (docs/seo/images/README.md):
// where things live, how a file is named after its bytes, and how the page
// data files and the server's image map are read and written. Node only.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  PAGE_CARD_ROOT,
  PAGE_COVER_FIGURE_ID,
  PAGE_FIGURE_ROOT,
  PAGE_FIGURE_TYPES,
  PAGE_HERO_FIGURE_ID,
  PAGE_IMAGE_FAMILIES,
  PAGE_IMAGE_RECORD_FILE,
  isPageBodyFigure,
  normalizePageImagePath,
  pageImageKey,
  pageImageKeyFromRecordFile,
  pageFigureSitemapSource,
  pageImagePathFromKey,
  pageImageRecordFile,
  stableStringify,
} from '../../../lib/seo/page-images.js'
import { TEMPLATE_THUMB_FIGURE_ID, packTemplateThumb } from '../../../lib/templates/template-thumbs.js'

const TEMPLATE_PAGE = /^\/templates\/[^/]+$/

export const CLIENT_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
export const PUBLIC_DIR = join(CLIENT_ROOT, 'public')
// A page's record is DATA_DIR/<key>/record.json (PAGE_IMAGE_RECORD_FILE).
export const DATA_DIR = join(CLIENT_ROOT, 'data/seo/page-images')
// What each page's words were made from (families/<family>.mjs wordFacts), in
// FACTS_DIR/<key>.json. Outside DATA_DIR, so no page loads it, and its name can
// carry the slug.
export const FACTS_DIR = join(CLIENT_ROOT, 'data/seo/page-image-facts')
export const IMAGE_MAP_FILE = join(CLIENT_ROOT, 'data/seo/page-images.generated.js')
// The covers the blog's list shows (pages/blog/index.vue): small, so the
// list page can carry them all.
export const COVER_MAP_FILE = join(CLIENT_ROOT, 'data/seo/page-covers.generated.js')
export const COVER_LIST_WIDTHS = Object.freeze([480, 800])
// The heroes of the pages that show one (hero.mjs), so those pages render
// them without loading their records.
export const HERO_MAP_FILE = join(CLIENT_ROOT, 'data/seo/page-heroes.generated.js')

/** The first 12 hex digits of a file's SHA-256: the hash in its name. */
export function contentHash(buffer) {
  return createHash('sha256').update(buffer).digest('hex').slice(0, 12)
}

// The code that draws and encodes the images, beside this file. Its hash is
// the renderer version each record keeps (inputs.renderer): the render script
// draws again every record another version drew, and the check fails on one,
// so no card or figure ships from an older renderer.
const RENDERER_FILES = Object.freeze(['card.mjs', 'encode.mjs', 'families/cards-render.mjs'])
// A hero (hero.mjs) has a version of its own (inputs.hero), kept by the pages
// that show one, so a change to its look draws the heroes again and no card.
const HERO_RENDERER_FILES = Object.freeze(['hero.mjs'])
// So does a diagram inside a blog post (diagram.mjs), in its own figure's
// inputs.renderer: a change to how diagrams are drawn draws them again, and
// no card.
const DIAGRAM_RENDERER_FILES = Object.freeze(['diagram.mjs', 'encode.mjs'])
// A product capture inside a blog post keeps the version of what cut and
// encoded it from its still (still.mjs) and of how its scene is hashed
// (captures/scenario.mjs), in its figure's inputs.encoder.
const STILL_ENCODER_FILES = Object.freeze(['still.mjs', 'encode.mjs', 'captures/scenario.mjs'])
// The phones of a card that shows two or three templates have a version of
// their own too (inputs.fan): a change to fan.mjs draws those cards again
// and no other.
const FAN_RENDERER_FILES = Object.freeze(['fan.mjs'])

function filesVersion(names) {
  const hash = createHash('sha256')
  for (const name of names) {
    hash.update(`${name}\n`)
    hash.update(readFileSync(join(dirname(fileURLToPath(import.meta.url)), name)))
  }
  return hash.digest('hex').slice(0, 12)
}

export const rendererVersion = () => filesVersion(RENDERER_FILES)
export const heroRendererVersion = () => filesVersion(HERO_RENDERER_FILES)
export const diagramRendererVersion = () => filesVersion(DIAGRAM_RENDERER_FILES)
export const stillEncoderVersion = () => filesVersion(STILL_ENCODER_FILES)

/**
 * The pixel size of a WebP or AVIF file, from its header (VP8, VP8L or VP8X;
 * AVIF's `ispe`), or null when it is neither.
 */
export function figureFileSize(buffer) {
  if (buffer.toString('latin1', 0, 4) === 'RIFF' && buffer.toString('latin1', 8, 12) === 'WEBP') {
    const chunk = buffer.toString('latin1', 12, 16)
    if (chunk === 'VP8X') return { width: 1 + buffer.readUIntLE(24, 3), height: 1 + buffer.readUIntLE(27, 3) }
    if (chunk === 'VP8 ') return { width: buffer.readUInt16LE(26) & 0x3FFF, height: buffer.readUInt16LE(28) & 0x3FFF }
    if (chunk === 'VP8L') {
      const bits = buffer.readUInt32LE(21)
      return { width: 1 + (bits & 0x3FFF), height: 1 + ((bits >> 14) & 0x3FFF) }
    }
    return null
  }
  if (buffer.toString('latin1', 4, 8) !== 'ftyp') return null
  const at = buffer.indexOf('ispe', 0, 'latin1')
  return at < 0 ? null : { width: buffer.readUInt32BE(at + 8), height: buffer.readUInt32BE(at + 12) }
}

// The HTML each diagram inside a blog post is drawn from (diagram.mjs):
// DIAGRAM_DIR/<name>.html, named by the post's figure entry (`diagram`).
export const DIAGRAM_DIR = join(dirname(fileURLToPath(import.meta.url)), 'diagrams')
export const diagramSourceFile = name => join(DIAGRAM_DIR, `${name}.html`)

/** The hash of a diagram's HTML, or null when it has none. */
export function diagramSourceHash(name) {
  const file = diagramSourceFile(name)
  return existsSync(file) ? contentHash(readFileSync(file)) : null
}
export const fanRendererVersion = () => filesVersion(FAN_RENDERER_FILES)

/** Whether a card page's card shows two or three templates on phones (fan.mjs). */
export const showsFan = page => Array.isArray(page?.entry?.visual?.phones)

export const publicFile = src => join(PUBLIC_DIR, ...src.split('/').filter(Boolean))

export function dataFileFor(path) {
  return join(DATA_DIR, ...pageImageRecordFile(path).split('/'))
}

function walkJson(dir) {
  if (!existsSync(dir)) return []
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) return walkJson(full)
    return name.endsWith('.json') ? [full] : []
  })
}

function readKeyed(dir, keyOf) {
  return walkJson(dir)
    .map((file) => {
      const key = keyOf(relative(dir, file).split(sep).join('/'))
      return { path: pageImagePathFromKey(key), file, data: JSON.parse(readFileSync(file, 'utf8')) }
    })
    .sort((a, b) => a.path.localeCompare(b.path))
}

function writeJson(file, data) {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`)
  return file
}

function recordKey(file) {
  const key = pageImageKeyFromRecordFile(file)
  if (key === null) {
    throw new Error(`data/seo/page-images/${file}: a page's record is data/seo/page-images/<key>/${PAGE_IMAGE_RECORD_FILE} (docs/seo/images/README.md)`)
  }
  return key
}

/** Every page record: `{ path, file, data }`, in a stable order. */
export function readPageImageData(dir = DATA_DIR) {
  return readKeyed(dir, recordKey)
}

export function writePageImageData(path, data, dir = DATA_DIR) {
  return writeJson(join(dir, ...pageImageRecordFile(path).split('/')), data)
}

/** Every page's facts file: `{ path, file, data }`, where data is `{ facts, drawn }`. */
export function readPageImageFacts(dir = FACTS_DIR) {
  return readKeyed(dir, file => file.replace(/\.json$/, ''))
}

/**
 * Keeps what a page's words were made from (`facts`), the words its card
 * image shows (`drawn`: the kicker and the headline), and the lines its
 * headline and sub broke into (`lines`), so a review reads every break as text.
 */
export function writePageImageFacts(path, data, dir = FACTS_DIR) {
  return writeJson(join(dir, `${pageImageKey(path)}.json`), data)
}

/** The pages whose card is live: every data file with a card and no pending render. */
export function cardEntries(records = readPageImageData()) {
  return records
    .filter(({ data }) => data.card && !data.pending)
    .map(({ path, data }) => [normalizePageImagePath(path), [data.card.src, data.card.alt]])
}

/**
 * The image sitemap's entries: each live page's figures, by the file its
 * markup names. The figures inside a post's text have a list of their own
 * (bodyFigureEntries), since each is hidden on its own.
 */
export function figureEntries(records = readPageImageData()) {
  return records
    .filter(({ data }) => !data.pending && Array.isArray(data.figures) && data.figures.length)
    .map(({ path, data }) => [normalizePageImagePath(path), data.figures.filter(figure => !isPageBodyFigure(figure)).map(pageFigureSitemapSource).filter(Boolean)])
    .filter(([, sources]) => sources.length)
}

/** The figures inside each live page's text, as `[id, the file its markup names]`, in the record's order. */
export function bodyFigureEntries(records = readPageImageData()) {
  return records
    .filter(({ data }) => !data.pending && Array.isArray(data.figures))
    .map(({ path, data }) => [normalizePageImagePath(path), data.figures
      .filter(isPageBodyFigure)
      .map(figure => [figure.id, pageFigureSitemapSource(figure)])
      .filter(([, src]) => src)])
    .filter(([, list]) => list.length)
}

const mapLiteral = (name, entries) => (entries.length
  ? `export const ${name} = Object.freeze({\n${entries.map(([path, entry]) => `  ${JSON.stringify(path)}: ${JSON.stringify(entry)},`).join('\n')}\n})`
  : `export const ${name} = Object.freeze({})`)

export function imageMapSource(records = readPageImageData()) {
  return [
    '// Generated by `npm run seo:images:render` from data/seo/page-images/. Do not',
    '// edit by hand: `npm run seo:images:check` fails when these maps and the',
    '// page image files disagree. Read only by server plugins and routes, so they',
    '// never reach the browser bundle.',
    '',
    '// path -> [card src, card alt] (server/plugins/page-cards.js).',
    mapLiteral('PAGE_CARDS', cardEntries(records)),
    '',
    '// path -> [figure src, ...] (server/plugins/sitemap-images.js).',
    mapLiteral('PAGE_FIGURE_IMAGES', figureEntries(records)),
    '',
    '// path -> [[figure id, src], ...], the figures inside a blog post\'s text,',
    '// each left out on its own while it is stale (server/plugins/sitemap-images.js).',
    mapLiteral('PAGE_BODY_FIGURE_IMAGES', bodyFigureEntries(records)),
    '',
    '// template slug -> [inputs.page, width, height, file, ...], the phone figure',
    '// each template card may show (server/routes/_templates/thumbs.get.js).',
    mapLiteral('TEMPLATE_THUMBS', templateThumbEntries(records)),
    '',
  ].join('\n')
}

/**
 * The phone figures the template cards may show as thumbnails
 * (lib/templates/template-thumbs.js): each live template page's, with the
 * hash of the form it shows (inputs.page). Whether a figure is still true is
 * decided where the page is served, so a change to a template's content file
 * leaves this map as it is.
 */
export function templateThumbEntries(records = readPageImageData()) {
  return records
    .filter(({ data }) => !data.pending)
    .map(({ path, data }) => [normalizePageImagePath(path), data])
    .filter(([path]) => TEMPLATE_PAGE.test(path))
    .map(([path, data]) => {
      const slug = path.slice('/templates/'.length)
      const figure = (data.figures || []).find(item => item.id === TEMPLATE_THUMB_FIGURE_ID)
      return [slug, packTemplateThumb(slug, figure, data.inputs?.page)]
    })
    .filter(([, entry]) => entry)
}

/**
 * The covers of live pages, as the blog's list needs them: the cover's size
 * and its files at COVER_LIST_WIDTHS. The list shows them beside each post's
 * title, so they need no alt text there.
 */
export function coverEntries(records = readPageImageData()) {
  return records
    .filter(({ data }) => !data.pending)
    .map(({ path, data }) => [normalizePageImagePath(path), (data.figures || []).find(figure => figure.id === PAGE_COVER_FIGURE_ID)])
    .filter(([, cover]) => cover)
    .map(([path, cover]) => [path, {
      width: cover.width,
      height: cover.height,
      files: cover.files
        .filter(file => COVER_LIST_WIDTHS.includes(file.width) && Object.values(PAGE_FIGURE_TYPES).includes(file.type))
        .map(({ src, type, width }) => ({ src, type, width })),
    }])
}

export function coverMapSource(records = readPageImageData()) {
  return [
    '// Generated by `npm run seo:images:render` from data/seo/page-images/. Do not',
    '// edit by hand: `npm run seo:images:check` fails when it and the page image',
    '// files disagree. The blog\'s list (pages/blog/index.vue) shows these covers.',
    '',
    '// path -> { width, height, files: [{ src, type, width }] }',
    mapLiteral('PAGE_COVERS', coverEntries(records)),
    '',
  ].join('\n')
}

/** The heroes of live pages, whole: the page shows each with its alt text and caption. */
export function heroEntries(records = readPageImageData()) {
  return records
    .filter(({ data }) => !data.pending)
    .map(({ path, data }) => [normalizePageImagePath(path), (data.figures || []).find(figure => figure.id === PAGE_HERO_FIGURE_ID)])
    .filter(([, hero]) => hero)
}

export function heroMapSource(records = readPageImageData()) {
  return [
    '// Generated by `npm run seo:images:render` from data/seo/page-images/. Do not',
    '// edit by hand: `npm run seo:images:check` fails when it and the page image',
    '// files disagree. The solutions pages and the government forms hub show',
    '// these heroes beside their titles (pageHeroFigure).',
    '',
    '// path -> the hero figure (lib/seo/page-images.js)',
    mapLiteral('PAGE_HEROES', heroEntries(records)),
    '',
  ].join('\n')
}

/** Every generated map, by the file it is written to. */
export function imageMaps(records = readPageImageData()) {
  return [
    [IMAGE_MAP_FILE, imageMapSource(records)],
    [COVER_MAP_FILE, coverMapSource(records)],
    [HERO_MAP_FILE, heroMapSource(records)],
  ]
}

export function writeImageMap(records = readPageImageData()) {
  for (const [file, source] of imageMaps(records)) writeFileSync(file, source)
}

/** The words a card image shows; when they change, the card is drawn again. */
export const drawnWords = ({ kicker, headline, sub }) => (sub ? { kicker, headline, sub } : { kicker, headline })

/** Every file under the family directories of /img/og and /img/figures. */
export function familyImageFiles() {
  const files = []
  for (const root of [PAGE_CARD_ROOT, PAGE_FIGURE_ROOT]) {
    for (const family of PAGE_IMAGE_FAMILIES) {
      const dir = publicFile(`${root}/${family}`)
      if (!existsSync(dir)) continue
      for (const name of readdirSync(dir)) files.push(`${root}/${family}/${name}`)
    }
  }
  return files.sort()
}

// How long a replaced card stays on the site: links shared before the change,
// and HTML cached before it, keep their preview (docs/seo/social-images.md).
// Cards are served from the site itself, so the repository has to keep them;
// a replaced figure leaves it at once, since the assets bucket goes on serving
// it for 187 days after its last upload (infra/terraform/cdn_assets.tf).
export const RETIRED_CARD_DAYS = 180

const addDays = (day, days) => new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)

/**
 * The card list a page keeps after a render: its new card, and the cards it
 * replaced in the last RETIRED_CARD_DAYS, each with the last day it is kept.
 * A replaced card that never shipped (`published` says no) goes at once: no
 * one can have shared it.
 */
export function retainCards(previous, card, today, { published = () => true } = {}) {
  const current = { ...card }
  delete current.previous
  const kept = (previous?.card?.previous || []).filter(entry => entry.until >= today && entry.src !== current.src)
  if (previous?.card?.src && previous.card.src !== current.src && published(previous.card.src)) {
    kept.unshift({ src: previous.card.src, bytes: previous.card.bytes, until: addDays(today, RETIRED_CARD_DAYS) })
  }
  return kept.length ? { ...current, previous: kept } : current
}

/** Every file a data file names: its card, the cards it still keeps, and each figure file. */
export function referencedFiles(data) {
  return [
    ...(data.card ? [{ src: data.card.src, bytes: data.card.bytes }] : []),
    ...(data.card?.previous || []).map(entry => ({ src: entry.src, bytes: entry.bytes })),
    ...(data.figures || []).flatMap(figure => figure.files.map(file => ({ src: file.src, bytes: file.bytes }))),
  ]
}

export const sameJson = (a, b) => stableStringify(a) === stableStringify(b)
